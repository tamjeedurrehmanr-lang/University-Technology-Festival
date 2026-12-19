import api from './api.js';

export const getPublicEvents = (params) => api.get('/public/events', { params }).then(({ data }) => data);
export const getEventDetails = (id) => api.get(`/public/events/${id}`).then(({ data }) => data.event);
export const getParticipantDashboard = () => api.get('/participant/dashboard').then(({ data }) => data);
export const getEventRegistration = (id) => api.get(`/events/${id}/registration`).then(({ data }) => data);
export const registerForEvent = (id) => api.post(`/events/${id}/register`).then(({ data }) => data);
export const cancelEventRegistration = (id) => api.delete(`/events/${id}/register`).then(({ data }) => data);
export const getMyRegistrations = () => api.get('/users/my-registrations').then(({ data }) => data.registrations);
export const getOrganizerEvents = (search) =>
  api.get('/organizer/events', { params: { search: search.trim() } }).then(({ data }) => data.events);
export const getOrganizerEventRegistrations = (eventId) =>
  api.get(`/organizer/events/${eventId}/registrations`).then(({ data }) => data);
export const getAdminEventRegistrations = (eventId) =>
  api.get(`/admin/events/${eventId}/registrations`).then(({ data }) => data);
export const withdrawOrganizerRegistration = (eventId, registrationId, reason) =>
  api.post(`/organizer/events/${eventId}/registrations/${registrationId}/withdraw`, { reason }).then(({ data }) => data);
export const createOrganizerEvent = (event) => api.post('/organizer/events', event);
export const updateOrganizerEvent = (id, event) => api.patch(`/organizer/events/${id}`, event);
export const deleteOrganizerEvent = (id) => api.delete(`/organizer/events/${id}`).then(({ data }) => data);
export const updateEventPublication = (event) =>
  api.post(`/organizer/events/${event._id}/${event.status === 'published' ? 'unpublish' : 'publish'}`);
export const publishAdminEvent = (id) => api.post(`/admin/events/${id}/publish`);
export const getAdminEvents = () => api.get('/admin/events').then(({ data }) => data.events);
