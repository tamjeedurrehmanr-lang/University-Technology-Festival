import api from './api.js';

export const getMyTeams = (eventId) =>
  api.get('/teams', { params: { eventId } }).then(({ data }) => data.teams);
export const getReceivedTeamInvitations = (eventId) =>
  api.get('/team-invitations/received', { params: { eventId } }).then(({ data }) => data.invitations);
export const getTeamInvitations = (teamId) =>
  api.get(`/teams/${teamId}/invitations`).then(({ data }) => data.invitations);
export const createCompetitionTeam = (eventId, name) =>
  api.post('/teams', { eventId, name }).then(({ data }) => data.team);
export const inviteTeamMember = (teamId, recipientEmail) =>
  api.post(`/teams/${teamId}/invitations`, { recipientEmail }).then(({ data }) => data.invitation);
export const respondToTeamInvitation = (invitationId, response) =>
  api.post(`/team-invitations/${invitationId}/${response}`).then(({ data }) => data);
export const revokeTeamInvitation = (invitationId) =>
  api.delete(`/team-invitations/${invitationId}`).then(({ data }) => data.invitation);
export const leaveCompetitionTeam = (teamId) =>
  api.post(`/teams/${teamId}/leave`).then(({ data }) => data.team);
export const transferTeamCaptain = (teamId, participantId) =>
  api.patch(`/teams/${teamId}/captain`, { participantId }).then(({ data }) => data.team);
export const submitTeamRegistration = (teamId) =>
  api.post(`/teams/${teamId}/register`).then(({ data }) => data);
export const withdrawTeamRegistration = (teamId) =>
  api.delete(`/teams/${teamId}/register`).then(({ data }) => data);
