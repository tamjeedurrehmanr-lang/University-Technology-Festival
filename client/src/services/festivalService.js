import api from './api.js';

export const getFestival = () => api.get('/public/festival').then(({ data }) => data.festival);
export const getOrganizerDashboard = () => api.get('/organizer/dashboard').then(({ data }) => data);
export const getAdminDashboard = () => api.get('/admin/dashboard').then(({ data }) => data);
export const saveFestivalSettings = (settings) => api.put('/admin/festival', settings).then(({ data }) => data.festival);
