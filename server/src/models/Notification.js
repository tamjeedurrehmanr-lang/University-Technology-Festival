import mongoose from 'mongoose';
import { NOTIFICATION_TYPES } from '../utils/registrationRules.js';

const notificationSchema = new mongoose.Schema({
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  notificationType: { type: String, enum: NOTIFICATION_TYPES, required: true },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  message: { type: String, required: true, trim: true, maxlength: 1000 },
  dedupeKey: { type: String, trim: true, maxlength: 180, immutable: true },
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', default: null },
  registration: { type: mongoose.Schema.Types.ObjectId, ref: 'Registration', default: null },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', default: null },
  invitation: { type: mongoose.Schema.Types.ObjectId, ref: 'TeamInvitation', default: null },
  isRead: { type: Boolean, default: false },
  readAt: { type: Date, default: null }
}, { timestamps: true });

notificationSchema.pre('validate', function validateReadState() {
  if (this.isRead && !this.readAt) this.readAt = new Date();
  if (!this.isRead) this.readAt = null;
});

notificationSchema.index({ recipient: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, createdAt: -1 });
notificationSchema.index(
  { dedupeKey: 1 },
  {
    unique: true,
    name: 'unique_notification_dedupe_key',
    partialFilterExpression: { dedupeKey: { $type: 'string' } }
  }
);

export default mongoose.model('Notification', notificationSchema);
