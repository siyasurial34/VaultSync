import mongoose from 'mongoose';
import { FILE_TYPES } from '../config.js';

/* A request created by an Admin or Manager asking some people for a document. */
const requestSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, minlength: 3, maxlength: 100 },
  description: { type: String, trim: true, maxlength: 300, default: 'Please submit the requested document.' },
  accept: { type: [{ type: String, enum: FILE_TYPES }], validate: [(v) => v.length > 0, 'Choose at least one file type'] },
  deadline: { type: Date, required: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  org: { type: String, required: true },
  assignees: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], default: [] },
  createdAt: { type: Date, default: Date.now }
});
requestSchema.index({ org: 1, createdAt: -1 });
requestSchema.index({ assignees: 1 });

export const DocRequest = mongoose.model('DocRequest', requestSchema);
