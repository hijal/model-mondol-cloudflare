import { describe, expect, it } from 'vitest';
import { anthropicToOpenai, openaiToAnthropic, translateStream } from './messages';

describe('anthropicToOpenai', () => {
	it('lifts the system prompt and keeps ordinary turns', () => {
		const out = anthropicToOpenai({
			model: 'anthropic/claude',
			system: 'be brief',
			max_tokens: 100,
			messages: [{ role: 'user', content: 'hi' }]
		});
		expect(out.messages).toEqual([
			{ role: 'system', content: 'be brief' },
			{ role: 'user', content: 'hi' }
		]);
		expect(out.max_tokens).toBe(100);
	});

	it('converts image blocks and multi-part content', () => {
		const out = anthropicToOpenai({
			model: 'm',
			messages: [
				{
					role: 'user',
					content: [
						{ type: 'text', text: 'what is this' },
						{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }
					]
				}
			]
		}) as { messages: { content: unknown }[] };
		expect(out.messages[0].content).toEqual([
			{ type: 'text', text: 'what is this' },
			{ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }
		]);
	});

	it('maps tool_use / tool_result and tool definitions', () => {
		const out = anthropicToOpenai({
			model: 'm',
			tools: [{ name: 'get_weather', description: 'w', input_schema: { type: 'object' } }],
			tool_choice: { type: 'any' },
			messages: [
				{ role: 'user', content: 'weather?' },
				{
					role: 'assistant',
					content: [{ type: 'tool_use', id: 'tu_1', name: 'get_weather', input: { city: 'SF' } }]
				},
				{
					role: 'user',
					content: [{ type: 'tool_result', tool_use_id: 'tu_1', content: 'sunny' }]
				}
			]
		}) as {
			tools: { function: { name: string; parameters: unknown } }[];
			tool_choice: unknown;
			messages: { role: string; tool_calls?: unknown; tool_call_id?: string }[];
		};
		expect(out.tools[0].function).toEqual({
			name: 'get_weather',
			description: 'w',
			parameters: { type: 'object' }
		});
		expect(out.tool_choice).toBe('required');
		expect(out.messages[1].tool_calls).toHaveLength(1);
		expect(out.messages[2]).toEqual({ role: 'tool', tool_call_id: 'tu_1', content: 'sunny' });
	});
});

describe('openaiToAnthropic', () => {
	it('wraps text and tool calls into content blocks', () => {
		const out = openaiToAnthropic(
			{
				id: 'chatcmpl-1',
				choices: [
					{
						message: {
							content: 'here',
							tool_calls: [{ id: 'call_1', function: { name: 'f', arguments: '{"x":1}' } }]
						},
						finish_reason: 'tool_calls'
					}
				],
				usage: { prompt_tokens: 10, completion_tokens: 4 }
			},
			'anthropic/claude'
		);
		expect(out.type).toBe('message');
		expect(out.content).toEqual([
			{ type: 'text', text: 'here' },
			{ type: 'tool_use', id: 'call_1', name: 'f', input: { x: 1 } }
		]);
		expect(out.stop_reason).toBe('tool_use');
		expect(out.usage).toEqual({ input_tokens: 10, output_tokens: 4 });
	});

	it('handles empty choices array and tool_choice none', () => {
		const out = openaiToAnthropic({ choices: [] }, 'm');
		expect(out.content).toEqual([]);
		const req = anthropicToOpenai({
			model: 'm',
			tool_choice: { type: 'none' },
			messages: [{ role: 'user', content: 'hi' }]
		});
		expect(req.tool_choice).toBe('none');
	});
});

describe('translateStream', () => {
	async function runStream(chunks: string[]): Promise<string> {
		const enc = new TextEncoder();
		const src = new ReadableStream<Uint8Array>({
			start(controller) {
				for (const c of chunks) {
					controller.enqueue(enc.encode(c));
				}
				controller.close();
			}
		});
		return new Response(src.pipeThrough(translateStream('m'))).text();
	}

	it('handles OpenAI usage-only final chunk with empty choices and emits input/output usage', async () => {
		const out = await runStream([
			'data: {"choices":[{"delta":{"content":"ok"}}]}\n\n',
			'data: {"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":5}}\n\n',
			'data: [DONE]\n\n'
		]);
		expect(out).toContain('"text":"ok"');
		expect(out).toContain('"input_tokens":12');
		expect(out).toContain('"output_tokens":5');
		expect(out).toContain('event: message_stop');
	});

	it('translates streamed tool_calls into tool_use and input_json_delta blocks', async () => {
		const out = await runStream([
			'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"get_weather","arguments":"{\\"city\\":"}}]}}]}\n\n',
			'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"SF\\"}"}}]},"finish_reason":"tool_calls"}]}\n\n',
			'data: [DONE]'
		]);
		expect(out).toContain('"type":"tool_use"');
		expect(out).toContain('"name":"get_weather"');
		expect(out).toContain('"type":"input_json_delta"');
		expect(out).toContain('"stop_reason":"tool_use"');
		expect(out).toContain('event: content_block_stop');
	});
});
