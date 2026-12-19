import {
  acceptTeamInvitation,
  createTeam,
  createTeamInvitation,
  declineTeamInvitation,
  getTeamDetails,
  getTeamRegistration,
  leaveTeam,
  listMyTeams,
  listReceivedInvitations,
  listTeamInvitations,
  registerTeam,
  revokeTeamInvitation,
  transferTeamCaptaincy,
  withdrawTeamRegistration
} from '../services/teamService.js';

export async function create(req, res) {
  res.status(201).json({ team: await createTeam(req.user.id, req.body) });
}

export async function mine(req, res) {
  res.json({ teams: await listMyTeams(req.user.id, req.query.eventId) });
}

export async function details(req, res) {
  res.json({ team: await getTeamDetails(req.params.teamId, req.user.id) });
}

export async function sendInvitation(req, res) {
  res.status(201).json({
    invitation: await createTeamInvitation(req.params.teamId, req.user.id, req.body)
  });
}

export async function pendingInvitations(req, res) {
  res.json({
    invitations: await listTeamInvitations(req.params.teamId, req.user.id)
  });
}

export async function receivedInvitations(req, res) {
  res.json({
    invitations: await listReceivedInvitations(req.user.id, req.query.eventId)
  });
}

export async function acceptInvitation(req, res) {
  res.json({
    team: await acceptTeamInvitation(req.params.invitationId, req.user.id)
  });
}

export async function declineInvitation(req, res) {
  res.json({
    invitation: await declineTeamInvitation(req.params.invitationId, req.user.id)
  });
}

export async function revokeInvitation(req, res) {
  res.json({
    invitation: await revokeTeamInvitation(req.params.invitationId, req.user.id)
  });
}

export async function leave(req, res) {
  res.json({ team: await leaveTeam(req.params.teamId, req.user.id) });
}

export async function transferCaptain(req, res) {
  res.json({
    team: await transferTeamCaptaincy(req.params.teamId, req.user.id, req.body)
  });
}

export async function registrationStatus(req, res) {
  res.json(await getTeamRegistration(req.params.teamId, req.user.id));
}

export async function submitRegistration(req, res) {
  res.status(201).json(await registerTeam(req.params.teamId, req.user.id));
}

export async function withdrawRegistration(req, res) {
  res.json(await withdrawTeamRegistration(req.params.teamId, req.user.id));
}
