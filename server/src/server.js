import mongoose from 'mongoose';
import { config } from './config.js';
import { createApp } from './app.js';

try {
  await mongoose.connect(config.mongoUri);
  console.log('MongoDB connected');
} catch (err) {
  console.error('Could not connect to MongoDB at ' + config.mongoUri + '\n' + err.message);
  console.error('Start MongoDB (or put a MongoDB Atlas link in server/.env) and try again.');
  process.exit(1);
}

createApp().listen(config.port, () => {
  console.log('VaultSync API running at http://localhost:' + config.port + '/api  (allowed browser origin: ' + config.clientOrigin + ')');
});
