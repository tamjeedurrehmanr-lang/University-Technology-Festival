import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import HttpError from '../utils/HttpError.js';
import { publicUser } from './authService.js';

export async function updateParticipantProfile(userId, profile) {
  const user = await User.findByIdAndUpdate(userId, profile, { returnDocument: 'after', runValidators: true });
  return publicUser(user);
}

export async function createStaffUser(data) {
  if (await User.exists({ email: data.email })) {
    throw new HttpError(409, 'An account with this email already exists.');
  }
  const user = await User.create({
    ...data,
    password: await bcrypt.hash(data.password, 12),
    university: '',
    division: null
  });
  return publicUser(user);
}

export async function listUsers({ search = '', role = '' }) {
  const validRoles = ['Participant', 'Organizer', 'Judge', 'Admin'];
  const users = await User.find({
    ...(validRoles.includes(role) ? { role } : {}),
    ...(search.trim() ? {
      $or: [
        { name: { $regex: escapeRegex(search.trim()), $options: 'i' } },
        { email: { $regex: escapeRegex(search.trim()), $options: 'i' } }
      ]
    } : {})
  }).sort({ name: 1 });
  return users.map(publicUser);
}

export async function getRoleCounts() {
  const grouped = await User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]);
  const counts = Object.fromEntries(['Participant', 'Organizer', 'Judge', 'Admin'].map((role) => [role, 0]));
  grouped.forEach(({ _id, count }) => { counts[_id] = count; });
  return counts;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
