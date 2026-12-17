import api from './api.js';

export const getCurrentUser = () => api.get('/auth/me').then(({ data }) => data.user);
export const signIn = (credentials) => api.post('/auth/login', credentials).then(({ data }) => data);
export const registerParticipant = (account) => api.post('/auth/register', account);
