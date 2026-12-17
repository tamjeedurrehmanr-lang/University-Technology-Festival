import { authenticateUser, publicUser, registerParticipant } from '../services/authService.js';

export async function register(req, res) {
  const user = await registerParticipant(req.body);
  res.status(201).json({ user });
}

export async function login(req, res) {
  res.json(await authenticateUser(req.body));
}

export function currentUser(req, res) {
  res.json({ user: publicUser(req.user) });
}
