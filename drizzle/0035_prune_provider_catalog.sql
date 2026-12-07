DELETE FROM `provider_catalog` WHERE `slug` NOT IN (SELECT `slug` FROM `providers`);
