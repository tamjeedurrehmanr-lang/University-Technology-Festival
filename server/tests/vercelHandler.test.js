import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../../api/index.js';
import { config } from '../src/config/env.js';

test('Vercel handler reports missing production configuration without connecting to MongoDB', async () => {
  const previousMongoUri = config.mongoUri;
  const previousJwtSecret = config.jwtSecret;
  config.mongoUri = undefined;
  config.jwtSecret = undefined;

  const response = {
    statusCode: null,
    body: null,
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };

  try {
    await handler({}, response);
    assert.equal(response.statusCode, 503);
    assert.match(response.body.message, /MONGODB_URI/);
    assert.match(response.body.message, /JWT_SECRET/);
  } finally {
    config.mongoUri = previousMongoUri;
    config.jwtSecret = previousJwtSecret;
  }
});
