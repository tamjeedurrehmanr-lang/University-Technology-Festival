import api from './api.js';

export const updateMyProfile = (profile) => api.patch('/users/me', profile).then(({ data }) => data.user);
export const createStaffUser = (user) => api.post('/admin/users', user);
export const getUsers = (params) => api.get('/admin/users', { params }).then(({ data }) => data.users);
