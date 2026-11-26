import mongoose from 'mongoose';

export const ANNOUNCEMENT_LIMITS = { titleMin: 3, titleMax: 100, messageMin: 5, messageMax: 1000 };

const announcementSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, minlength: ANNOUNCEMENT_LIMITS.titleMin, maxlength: ANNOUNCEMENT_LIMITS.titleMax },
  message: { type: String, required: true, trim: true, minlength: ANNOUNCEMENT_LIMITS.messageMin, maxlength: ANNOUNCEMENT_LIMITS.messageMax },
  important: { type: Boolean, default: false },
  expiresAt: { type: Date, default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});
announcementSchema.index({ createdAt: -1 });

// An announcement with no expiry date never expires
announcementSchema.methods.isActive = function () {
  return !this.expiresAt || this.expiresAt.getTime() >= Date.now();
};
// Reusable query: "only the active ones"
announcementSchema.statics.activeFilter = function () {
  return { $or: [{ expiresAt: null }, { expiresAt: { $gte: new Date() } }] };
};

export const Announcement = mongoose.model('Announcement', announcementSchema);
