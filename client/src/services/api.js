import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  timeout: 15000
});
api.interceptors.request.use((request) => {
  const token = localStorage.getItem('festival-token');
  if (token) request.headers.Authorization = `Bearer ${token}`;
  return request;
});

export function errorMessage(error) {
  return error.response?.data?.message || error.message || 'The request could not be completed.';
}

export default api;
