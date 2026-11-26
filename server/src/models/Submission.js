import mongoose from 'mongoose';

/* One person's answer to one request. It keeps a SNAPSHOT of the chosen document (name, version, size),
   so the reviewer sees exactly what was submitted even if the owner later edits the file. */
const historySchema = new mongoose.Schema({
  status: String, by: String, remark: { type: String, default: '' }, at: { type: Date, default: Date.now }
}, { _id: false });

const submissionSchema = new mongoose.Schema({
  request: { type: mongoose.Schema.Types.ObjectId, ref: 'DocRequest', required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  doc: { type: mongoose.Schema.Types.ObjectId, ref: 'Document', required: true },
  docName: String,
  docVersion: Number,
  docSize: Number,
  docType: String,
  status: { type: String, enum: ['Pending', 'Approved', 'Rejected', 'Withdrawn'], default: 'Pending' },
  remark: { type: String, default: '' },
  reviewedBy: { type: String, default: null },
  reviewedAt: { type: Date, default: null },
  submittedAt: { type: Date, default: Date.now },
  history: { type: [historySchema], default: [] }
});
// One submission per person per request (a resubmission updates the same record)
submissionSchema.index({ request: 1, user: 1 }, { unique: true });
submissionSchema.index({ doc: 1 });

export const Submission = mongoose.model('Submission', submissionSchema);
