import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { ROLES } from '../config.js';

/* A person who can log in. The password is never stored as plain text:
   the pre-save hook below hashes it with bcrypt, and `select: false` keeps the hash
   out of normal queries. */
const userSchema = new mongoose.Schema({
  name: { type: String, required: [true, 'Name is required'], trim: true, minlength: [2, 'Name must be at least 2 characters'], maxlength: 60 },
  email: {
    type: String, required: [true, 'Email is required'], unique: true, lowercase: true, trim: true,
    match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email address']
  },
  password: { type: String, required: true, select: false },
  role: { type: String, enum: ROLES, default: 'User' },
  org: { type: String, trim: true, default: 'Demo University' },
  createdAt: { type: Date, default: Date.now }
});

// Mongoose middleware: runs before every save; hashes the password only when it changed
userSchema.pre('save', async function () {
  if (this.isModified('password')) this.password = await bcrypt.hash(this.password, 10);
});

// Instance method: compare a typed password with the stored hash
userSchema.methods.comparePassword = function (plain) {
  return bcrypt.compare(plain, this.password);
};

export const User = mongoose.model('User', userSchema);
