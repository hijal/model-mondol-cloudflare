type Json = Record<string, unknown>;

interface AnthropicBlock {
	type: string;
	text?: string;
	source?: { type?: string; media_type?: string; data?: string; url?: string };
	id?: string;
	name?: string;
	input?: unknown;
	tool_use_id?: string;
	content?: unknown;
	is_error?: boolean;
}

function textOf(content: unknown): string {
	if (typeof content === 'string') {
		return content;
	}
	if (Array.isArray(content)) {
		return content
			.filter((b) => b && typeof b === 'object' && (b as AnthropicBlock).type === 'text')
			.map((b) => (b as AnthropicBlock).text ?? '')
			.join('\n');
	}
	return '';
}

function toOpenAiContent(content: unknown): unknown {
	if (typeof content === 'string') {
		return content;
	}
	if (!Array.isArray(content)) {
		return '';
	}
	const parts: Json[] = [];
	for (const raw of content) {
		const b = raw as AnthropicBlock;
		if (b?.type === 'text') {
			parts.push({ type: 'text', text: b.text ?? '' });
		} else if (b?.type === 'image' && b.source) {
			const url =
				b.source.type === 'url'
					? (b.source.url ?? '')
					: `data:${b.source.media_type ?? 'image/png'};base64,${b.source.data ?? ''}`;
			parts.push({ type: 'image_url', image_url: { url } });
		}
	}
	if (parts.length === 1 && parts[0].type === 'text') {
		return parts[0].text;
	}
	return parts;
}

function convertMessages(messages: unknown[]): Json[] {
	const out: Json[] = [];
	for (const raw of messages) {
		const m = raw as { role?: string; content?: unknown };
		const blocks = Array.isArray(m.content) ? (m.content as AnthropicBlock[]) : null;

		if (m.role === 'assistant' && blocks) {
			const toolCalls = blocks
				.filter((b) => b.type === 'tool_use')
				.map((b) => ({
					id: b.id,
					type: 'function',
					function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) }
				}));
			const msg: Json = { role: 'assistant', content: textOf(m.content) || null };
			if (toolCalls.length) {
				msg.tool_calls = toolCalls;
			}
			out.push(msg);
			continue;
		}

		if (m.role === 'user' && blocks && blocks.some((b) => b.type === 'tool_result')) {
			for (const b of blocks) {
				if (b.type === 'tool_result') {
					out.push({
						role: 'tool',
						tool_call_id: b.tool_use_id,
						content: typeof b.content === 'string' ? b.content : textOf(b.content)
					});
				}
			}
			const rest = blocks.filter((b) => b.type !== 'tool_result');
			if (rest.length) {
				out.push({ role: 'user', content: toOpenAiContent(rest) });
			}
			continue;
		}

		out.push({ role: m.role ?? 'user', content: toOpenAiContent(m.content) });
	}
	return out;
}

function convertTools(tools: unknown): unknown {
	if (!Array.isArray(tools)) {
		return undefined;
	}
	return tools.map((raw) => {
		const t = raw as { name?: string; description?: string; input_schema?: unknown };
		return {
			type: 'function',
			function: { name: t.name, description: t.description, parameters: t.input_schema ?? {} }
		};
	});
}

function convertToolChoice(choice: unknown): unknown {
	if (!choice || typeof choice !== 'object') {
		return undefined;
	}
	const c = choice as { type?: string; name?: string };
	if (c.type === 'auto') {
		return 'auto';
	}
	if (c.type === 'none') {
		return 'none';
	}
	if (c.type === 'any') {
		return 'required';
	}
	if (c.type === 'tool' && c.name) {
		return { type: 'function', function: { name: c.name } };
	}
	return undefined;
}

export function anthropicToOpenai(body: Json): Json {
	const messages: Json[] = [];
	if (typeof body.system === 'string' && body.system) {
		messages.push({ role: 'system', content: body.system });
	} else if (Array.isArray(body.system)) {
		messages.push({ role: 'system', content: textOf(body.system) });
	}
	messages.push(...convertMessages(Array.isArray(body.messages) ? body.messages : []));

	const out: Json = { model: body.model, messages };
	if (typeof body.max_tokens === 'number') {
		out.max_tokens = body.max_tokens;
	}
	if (typeof body.temperature === 'number') {
		out.temperature = body.temperature;
	}
	if (typeof body.top_p === 'number') {
		out.top_p = body.top_p;
	}
	if (body.stream === true) {
		out.stream = true;
	}
	if (Array.isArray(body.stop_sequences)) {
		out.stop = body.stop_sequences;
	}
	const tools = convertTools(body.tools);
	if (tools) {
		out.tools = tools;
	}
	const toolChoice = convertToolChoice(body.tool_choice);
	if (toolChoice !== undefined) {
		out.tool_choice = toolChoice;
	}
	if (body.metadata && typeof body.metadata === 'object') {
		out.metadata = body.metadata;
	}
	return out;
}

const STOP_REASON: Record<string, string> = {
	stop: 'end_turn',
	length: 'max_tokens',
	tool_calls: 'tool_use',
	content_filter: 'stop_sequence'
};

interface OpenAiChoice {
	message?: {
		content?: string | null;
		tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[];
	};
	finish_reason?: string;
}

export function openaiToAnthropic(res: Json, model: unknown): Json {
	const choice = (
		Array.isArray(res.choices) && res.choices[0] ? res.choices[0] : {}
	) as OpenAiChoice;
	const content: Json[] = [];
	if (choice.message?.content) {
		content.push({ type: 'text', text: choice.message.content });
	}
	for (const call of choice.message?.tool_calls ?? []) {
		let input: unknown;
		try {
			input = JSON.parse(call.function?.arguments || '{}');
		} catch {
			input = {};
		}
		content.push({ type: 'tool_use', id: call.id, name: call.function?.name, input });
	}
	const usage = (res.usage ?? {}) as { prompt_tokens?: number; completion_tokens?: number };
	return {
		id: res.id ?? `msg_${Math.random().toString(36).slice(2)}`,
		type: 'message',
		role: 'assistant',
		model,
		content,
		stop_reason: STOP_REASON[choice.finish_reason ?? 'stop'] ?? 'end_turn',
		stop_sequence: null,
		usage: {
			input_tokens: usage.prompt_tokens ?? 0,
			output_tokens: usage.completion_tokens ?? 0
		}
	};
}

function sse(event: string, data: Json): string {
	return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export function translateStream(model: unknown): TransformStream<Uint8Array, Uint8Array> {
	const decoder = new TextDecoder();
	const encoder = new TextEncoder();
	let buffer = '';
	let started = false;
	let nextIndex = 0;
	let textIndex: number | null = null;
	const toolBlocks = new Map<number, number>();
	let finish = 'stop';
	let usage: { prompt_tokens?: number; completion_tokens?: number } = {};

	function start(controller: TransformStreamDefaultController<Uint8Array>) {
		if (started) {
			return;
		}
		started = true;
		controller.enqueue(
			encoder.encode(
				sse('message_start', {
					type: 'message_start',
					message: {
						id: `msg_${Math.random().toString(36).slice(2)}`,
						type: 'message',
						role: 'assistant',
						model,
						content: [],
						stop_reason: null,
						usage: { input_tokens: 0, output_tokens: 0 }
					}
				})
			)
		);
	}

	function closeText(controller: TransformStreamDefaultController<Uint8Array>) {
		if (textIndex === null) {
			return;
		}
		controller.enqueue(
			encoder.encode(sse('content_block_stop', { type: 'content_block_stop', index: textIndex }))
		);
		textIndex = null;
	}

	function processLine(line: string, controller: TransformStreamDefaultController<Uint8Array>) {
		const trimmed = line.trim();
		if (!trimmed.startsWith('data:')) {
			return;
		}
		const payload = trimmed.slice(5).trim();
		if (payload === '[DONE]') {
			return;
		}
		let obj: Json;
		try {
			const parsed = JSON.parse(payload);
			if (!parsed || typeof parsed !== 'object') {
				return;
			}
			obj = parsed as Json;
		} catch {
			return;
		}
		const choice = (Array.isArray(obj.choices) && obj.choices[0] ? obj.choices[0] : {}) as {
			delta?: {
				content?: string;
				tool_calls?: {
					index?: number;
					id?: string;
					function?: { name?: string; arguments?: string };
				}[];
			};
			finish_reason?: string;
		};
		if (obj.usage && typeof obj.usage === 'object') {
			usage = obj.usage as typeof usage;
		}
		start(controller);
		const delta = choice.delta?.content;
		if (delta) {
			if (textIndex === null) {
				textIndex = nextIndex++;
				controller.enqueue(
					encoder.encode(
						sse('content_block_start', {
							type: 'content_block_start',
							index: textIndex,
							content_block: { type: 'text', text: '' }
						})
					)
				);
			}
			controller.enqueue(
				encoder.encode(
					sse('content_block_delta', {
						type: 'content_block_delta',
						index: textIndex,
						delta: { type: 'text_delta', text: delta }
					})
				)
			);
		}
		if (Array.isArray(choice.delta?.tool_calls)) {
			closeText(controller);
			for (const tc of choice.delta.tool_calls) {
				const tcKey = tc.index ?? 0;
				let blockIdx = toolBlocks.get(tcKey);
				if (blockIdx === undefined) {
					blockIdx = nextIndex++;
					toolBlocks.set(tcKey, blockIdx);
					controller.enqueue(
						encoder.encode(
							sse('content_block_start', {
								type: 'content_block_start',
								index: blockIdx,
								content_block: {
									type: 'tool_use',
									id: tc.id || `toolu_${Math.random().toString(36).slice(2)}`,
									name: tc.function?.name || '',
									input: {}
								}
							})
						)
					);
				}
				if (tc.function?.arguments) {
					controller.enqueue(
						encoder.encode(
							sse('content_block_delta', {
								type: 'content_block_delta',
								index: blockIdx,
								delta: { type: 'input_json_delta', partial_json: tc.function.arguments }
							})
						)
					);
				}
			}
		}
		if (choice.finish_reason) {
			finish = choice.finish_reason;
		}
	}

	return new TransformStream({
		transform(chunk, controller) {
			buffer += decoder.decode(chunk, { stream: true });
			const lines = buffer.split('\n');
			buffer = lines.pop() ?? '';
			for (const line of lines) {
				processLine(line, controller);
			}
		},
		flush(controller) {
			buffer += decoder.decode();
			if (buffer.trim()) {
				for (const line of buffer.split('\n')) {
					processLine(line, controller);
				}
			}
			start(controller);
			closeText(controller);
			for (const idx of toolBlocks.values()) {
				controller.enqueue(
					encoder.encode(sse('content_block_stop', { type: 'content_block_stop', index: idx }))
				);
			}
			const deltaUsage: Json = { output_tokens: usage.completion_tokens ?? 0 };
			if (usage.prompt_tokens != null) {
				deltaUsage.input_tokens = usage.prompt_tokens;
			}
			controller.enqueue(
				encoder.encode(
					sse('message_delta', {
						type: 'message_delta',
						delta: { stop_reason: STOP_REASON[finish] ?? 'end_turn', stop_sequence: null },
						usage: deltaUsage
					})
				)
			);
			controller.enqueue(encoder.encode(sse('message_stop', { type: 'message_stop' })));
		}
	});
}
