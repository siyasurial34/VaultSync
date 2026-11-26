import mongoose from 'mongoose';
import { FOLDERS, CATEGORIES, FILE_TYPES } from '../config.js';

/* Every stored version of a document is EMBEDDED inside the document (a version never exists on its own),
   while the owner is REFERENCED (a person exists independently of documents). */
const versionSchema = new mongoose.Schema({
  v: { type: Number, required: true },
  size: { type: Number, required: true },
  note: { type: String, default: '' },
  by: { type: String, default: '' },
  file: { type: String, required: true },      // name of the file on disk (inside the uploads folder)
  date: { type: Date, default: Date.now }
}, { _id: false });

const documentSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: true, trim: true },
  type: { type: String, enum: FILE_TYPES, required: true },
  size: { type: Number, required: true },
  folder: { type: String, enum: FOLDERS, default: 'General' },
  category: { type: String, enum: CATEGORIES, default: 'Other' },
  tags: { type: [String], default: [] },
  favorite: { type: Boolean, default: false },
  org: { type: String, default: '' },
  validTill: { type: Date, default: null },
  accessCount: { type: Number, default: 0 },
  currentVersion: { type: Number, default: 1 },
  versions: { type: [versionSchema], default: [] },
  uploadedAt: { type: Date, default: Date.now }
});

// Compound index: the vault list always filters by owner and sorts by upload date
documentSchema.index({ owner: 1, uploadedAt: -1 });
documentSchema.index({ owner: 1, folder: 1 });

// Virtual: the version record that is currently active (not stored, computed when needed)
documentSchema.virtual('current').get(function () {
  return this.versions.find((x) => x.v === this.currentVersion);
});

// Static method: total bytes a person stores (every version counts)
documentSchema.statics.usedBytes = async function (ownerId) {
  const docs = await this.find({ owner: ownerId }).select('versions.size');
  return docs.reduce((sum, d) => sum + d.versions.reduce((s, v) => s + v.size, 0), 0);
};

// Static method using the AGGREGATION pipeline: storage per folder (every version counts)
//   $match  -> only this person's documents
//   $unwind -> one row per stored version
//   $group  -> add up bytes and count versions for each folder
//   $sort   -> biggest folder first
documentSchema.statics.storageByFolder = function (ownerId) {
  return this.aggregate([
    { $match: { owner: ownerId } },
    { $unwind: '$versions' },
    { $group: { _id: '$folder', bytes: { $sum: '$versions.size' }, versions: { $sum: 1 } } },
    { $sort: { bytes: -1 } }
  ]).then((rows) => rows.map((r) => ({ folder: r._id, bytes: r.bytes, versions: r.versions })));
};

export const Document = mongoose.model('Document', documentSchema);
