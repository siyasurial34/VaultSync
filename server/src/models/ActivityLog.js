import mongoose from 'mongoose';

/* Audit trail. `user` is who did it, `subject` is whose data it was about (so an owner can see
   who touched their documents). scope 'org' = organization-level event, 'personal' = a person's own vault. */
const logSchema = new mongoose.Schema({
  user: { type: String, required: true },
  subject: { type: String, required: true },
  action: { type: String, required: true },
  detail: { type: String, default: '' },
  scope: { type: String, enum: ['org', 'personal'], default: 'personal' },
  createdAt: { type: Date, default: Date.now }
});
logSchema.index({ createdAt: -1 });
logSchema.index({ user: 1 });
logSchema.index({ subject: 1 });

export const ActivityLog = mongoose.model('ActivityLog', logSchema);
