import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import HttpError from '../utils/HttpError.js';
import { config } from '../config/env.js';

export function publicUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    university: user.university,
    division: user.division,
    role: user.role
  };
}

export async function registerParticipant(data) {
  if (await User.exists({ email: data.email })) {
    throw new HttpError(409, 'An account with this email already exists.');
  }
  const user = await User.create({
    ...data,
    password: await bcrypt.hash(data.password, 12),
    role: 'Participant'
  });
  return publicUser(user);
}

export async function authenticateUser({ email, password }) {
  const user = await User.findOne({ email }).select('+password');
  if (!user || !(await bcrypt.compare(password, user.password))) {
    throw new HttpError(401, 'Email or password is incorrect.');
  }
  if (user.status && user.status !== 'Active') {
    throw new HttpError(403, 'This account is not active. Contact an administrator.');
  }
  return {
    token: jwt.sign({ sub: user.id }, config.jwtSecret, { expiresIn: config.jwtExpiresIn }),
    user: publicUser(user)
  };
}
