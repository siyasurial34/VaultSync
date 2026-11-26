import mongoose from 'mongoose';

/* A share link lets someone outside the vault open ONE document, with limits set by the owner.
   The optional link password is stored as a bcrypt hash, like account passwords. */
const shareLinkSchema = new mongoose.Schema({
  token: { type: String, required: true, unique: true },
  doc: { type: mongoose.Schema.Types.ObjectId, ref: 'Document', required: true },
  docName: { type: String, required: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, enum: ['Public', 'Private'], default: 'Public' },
  permission: { type: String, enum: ['view', 'download'], default: 'download' },
  passwordHash: { type: String, default: '' },
  expiry: { type: Date, required: true },
  maxDownloads: { type: Number, required: true, min: 1, max: 100 },
  downloads: { type: Number, default: 0 },
  active: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now }
});
shareLinkSchema.index({ createdBy: 1, createdAt: -1 });

// 'active' | 'revoked' | 'expired' | 'exhausted'
shareLinkSchema.methods.status = function () {
  if (!this.active) return 'revoked';
  if (Date.now() > this.expiry.getTime()) return 'expired';
  if (this.maxDownloads > 0 && this.downloads >= this.maxDownloads) return 'exhausted';
  return 'active';
};

export const ShareLink = mongoose.model('ShareLink', shareLinkSchema);
