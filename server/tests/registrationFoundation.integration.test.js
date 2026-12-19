import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import Event from '../src/models/Event.js';
import Notification from '../src/models/Notification.js';
import Registration from '../src/models/Registration.js';
import Team from '../src/models/Team.js';
import TeamInvitation from '../src/models/TeamInvitation.js';
import TeamMembership from '../src/models/TeamMembership.js';
import User from '../src/models/User.js';
import { authenticateUser } from '../src/services/authService.js';
import { createNotification, listNotificationsForUser, markNotificationRead } from '../src/services/notificationService.js';
import {
  validateTeamInvitation,
  validateTeamMembership,
  validateTeamRoster,
  validateRegistrationEntry
} from '../src/services/registrationFoundation.js';
import { schemas } from '../src/utils/validationSchemas.js';

function isolatedTestUri(baseUri) {
  const uri = new URL(baseUri);
  const database = uri.pathname.replace(/^\/+/, '').split('/')[0];
  assert.match(database, /test/i, 'MONGODB_TEST_URI must name a dedicated test database.');
  uri.pathname = `/utf_foundation_test_${randomUUID().replace(/-/g, '')}`;
  return uri.toString();
}

test('P07 foundation schemas enforce roles, team size, history, and status values', async () => {
  const participantId = new mongoose.Types.ObjectId().toString();
  const otherId = new mongoose.Types.ObjectId().toString();
  const eventId = new mongoose.Types.ObjectId().toString();
  const teamId = new mongoose.Types.ObjectId().toString();

  const registration = schemas.registration.parse({
    name: 'Participant One',
    email: '  USER@Example.COM ',
    password: 'a-secure-password',
    university: 'Test University',
    division: 'A',
    role: 'Admin'
  });
  assert.equal(registration.email, 'user@example.com');
  assert.equal('role' in registration, false);
  assert.throws(() => schemas.profile.parse({
    name: 'Participant One',
    university: 'Test University',
    division: 'C'
  }));
  assert.throws(() => schemas.accountRole.parse('Superuser'));
  assert.throws(() => schemas.division.parse('D'));
  assert.throws(() => schemas.event.parse({
    code: 'COMP01',
    title: 'Invalid Format',
    description: 'Invalid event format.',
    format: 'Tournament',
    capacity: 2,
    fee: 0,
    opensAt: '2031-01-01T10:00:00Z',
    closesAt: '2031-01-02T10:00:00Z',
    organizer: participantId
  }));
  assert.throws(() => schemas.teamRoster.parse({
    captainId: participantId,
    participantIds: [participantId]
  }));
  assert.throws(() => schemas.teamRoster.parse({
    captainId: participantId,
    participantIds: [participantId, participantId]
  }));
  assert.throws(() => schemas.teamRoster.parse({
    captainId: participantId,
    participantIds: [participantId, otherId, new mongoose.Types.ObjectId().toString(), new mongoose.Types.ObjectId().toString(), new mongoose.Types.ObjectId().toString()]
  }));
  assert.throws(() => schemas.teamRoster.parse({
    captainId: participantId,
    participantIds: [otherId, new mongoose.Types.ObjectId().toString()]
  }));
  assert.throws(() => schemas.registrationEntryCreate.parse({
    eventId,
    entryType: 'Team'
  }));
  assert.throws(() => schemas.registrationEntryCreate.parse({
    eventId,
    entryType: 'Individual',
    teamId
  }));
  assert.throws(() => schemas.teamMembershipRecord.parse({
    teamId,
    eventId,
    participantId,
    membershipStatus: 'Left',
    joinedAt: new Date()
  }));
  assert.throws(() => schemas.teamInvitationRecord.parse({
    teamId,
    eventId,
    inviterId: participantId,
    recipientEmail: 'not-an-email',
    status: 'Unexpected',
    expiresAt: new Date(Date.now() + 60_000)
  }));

  const normalizedUser = new User({
    name: 'Participant One',
    email: '  USER@Example.COM ',
    password: 'hashed-password',
    role: 'Participant',
    division: 'A'
  });
  assert.equal(normalizedUser.email, 'user@example.com');
  await assert.rejects(
    new User({
      name: 'Invalid Role',
      email: 'invalid@example.com',
      password: 'hashed-password',
      role: 'Superuser'
    }).validate(),
    mongoose.Error.ValidationError
  );
  await assert.rejects(
    new Event({
      code: 'INVALID1',
      title: 'Invalid Capacity',
      description: 'Capacity must be positive.',
      format: 'Workshop',
      capacity: 0,
      fee: 0,
      opensAt: new Date('2031-01-01T10:00:00Z'),
      closesAt: new Date('2031-01-02T10:00:00Z'),
      organizer: new mongoose.Types.ObjectId()
    }).validate(),
    mongoose.Error.ValidationError
  );
});

test('foundation indexes, relationships, registrations, invitations, and notifications persist safely', {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  await mongoose.connect(isolatedTestUri(process.env.MONGODB_TEST_URI));
  t.after(async () => {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  await Promise.all([
    Event.init(),
    Notification.init(),
    Registration.init(),
    Team.init(),
    TeamInvitation.init(),
    TeamMembership.init(),
    User.init()
  ]);
  const password = await bcrypt.hash('foundation-test-password', 4);
  const [captain, member, otherMember, secondUser] = await User.create([
    { name: 'Captain', email: 'captain@foundation.test', password, role: 'Participant', division: 'A' },
    { name: 'Member', email: 'member@foundation.test', password, role: 'Participant', division: 'B' },
    { name: 'Other Member', email: 'other@foundation.test', password, role: 'Participant', division: 'C' },
    { name: 'Second User', email: 'second@foundation.test', password, role: 'Participant', division: 'A' }
  ]);
  const suspendedUser = await User.create({
    name: 'Suspended User',
    email: 'suspended@foundation.test',
    password,
    role: 'Participant',
    division: 'A',
    status: 'Suspended'
  });
  await assert.rejects(
    authenticateUser({ email: suspendedUser.email, password: 'foundation-test-password' }),
    { status: 403 }
  );
  const organizer = await User.create({
    name: 'Organizer',
    email: 'organizer@foundation.test',
    password,
    role: 'Organizer'
  });
  const event = await Event.create({
    code: 'FOUNDATION01',
    title: 'Foundation Competition',
    description: 'Disposable foundation integration event.',
    format: 'Competition',
    capacity: 10,
    fee: 0,
    opensAt: new Date('2031-01-01T00:00:00Z'),
    closesAt: new Date('2031-02-01T00:00:00Z'),
    organizer,
    status: 'published'
  });
  const team = await Team.create({
    name: 'Foundation Team',
    code: 'FOUNDATIONTEAM1',
    event,
    captain
  });
  const workshop = await Event.create({
    code: 'FOUNDATIONWS1',
    title: 'Foundation Workshop',
    description: 'Disposable Workshop event.',
    format: 'Workshop',
    capacity: 10,
    fee: 0,
    opensAt: new Date('2031-01-01T00:00:00Z'),
    closesAt: new Date('2031-02-01T00:00:00Z'),
    organizer,
    status: 'published'
  });
  await assert.rejects(
    validateRegistrationEntry({
      eventId: event.id,
      entryType: 'Individual',
      participantId: captain.id
    }),
    { status: 400 }
  );
  const validIndividualEntry = await validateRegistrationEntry({
    eventId: workshop.id,
    entryType: 'Individual',
    participantId: captain.id
  });
  assert.equal(String(validIndividualEntry.participant.id), String(captain.id));
  const validTeamEntry = await validateRegistrationEntry({
    eventId: event.id,
    entryType: 'Team',
    teamId: team.id
  });
  assert.equal(String(validTeamEntry.team.id), String(team.id));
  await assert.rejects(
    validateRegistrationEntry({
      eventId: workshop.id,
      entryType: 'Team',
      teamId: team.id
    }),
    { status: 400 }
  );

  const validatedRoster = await validateTeamRoster({
    eventId: event.id,
    actorId: captain.id,
    participantIds: [captain.id, member.id]
  });
  assert.equal(validatedRoster.participants.length, 2);
  await TeamMembership.create([
    { team, event, participant: captain },
    { team, event, participant: member }
  ]);
  await assert.rejects(
    validateTeamRoster({
      eventId: event.id,
      actorId: captain.id,
      participantIds: [captain.id, otherMember.id]
    }),
    { status: 409 }
  );
  await assert.rejects(
    TeamMembership.create({ team, event, participant: captain }),
    (error) => error.code === 11000
  );
  const membershipCheck = await validateTeamMembership({
    teamId: team.id,
    eventId: event.id,
    participantId: otherMember.id
  });
  assert.equal(String(membershipCheck.participant.id), String(otherMember.id));
  const invitationCheck = await validateTeamInvitation({
    teamId: team.id,
    eventId: event.id,
    inviterId: captain.id,
    recipientEmail: secondUser.email
  });
  assert.equal(String(invitationCheck.recipient.id), String(secondUser.id));
  await assert.rejects(createNotification({
    recipientId: captain.id,
    notificationType: 'TeamInvitation',
    title: 'Invalid cross-reference',
    message: 'This event does not own the team.',
    eventId: workshop.id,
    teamId: team.id
  }), { status: 400 });
  await assert.rejects(createNotification({
    recipientId: new mongoose.Types.ObjectId().toString(),
    notificationType: 'TeamInvitation',
    title: 'Invalid recipient',
    message: 'Recipient must exist.'
  }), { status: 404 });
  await assert.rejects(
    validateTeamInvitation({
      teamId: team.id,
      eventId: event.id,
      inviterId: otherMember.id,
      recipientEmail: secondUser.email
    }),
    { status: 403 }
  );

  const invitation = await TeamInvitation.create({
    team,
    event,
    inviter: captain,
    recipient: secondUser,
    recipientEmail: '  SECOND@FOUNDATION.TEST ',
    expiresAt: new Date(Date.now() + 60_000)
  });
  assert.equal(invitation.recipientEmail, 'second@foundation.test');
  await assert.rejects(
    TeamInvitation.create({
      team,
      event,
      inviter: captain,
      recipient: secondUser,
      recipientEmail: 'second@foundation.test',
      expiresAt: new Date(Date.now() + 60_000)
    }),
    (error) => error.code === 11000
  );
  invitation.status = 'Declined';
  await invitation.save();
  await TeamInvitation.create({
    team,
    event,
    inviter: captain,
    recipient: secondUser,
    recipientEmail: 'second@foundation.test',
    expiresAt: new Date(Date.now() + 60_000)
  });
  const otherTeam = await Team.create({
    name: 'Another Foundation Team',
    code: 'FOUNDATIONTEAM2',
    event,
    captain: otherMember
  });
  await assert.rejects(
    TeamInvitation.create({
      team: otherTeam,
      event,
      inviter: otherMember,
      recipient: secondUser,
      recipientEmail: secondUser.email,
      expiresAt: new Date(Date.now() + 60_000)
    }),
    (error) => error.code === 11000
  );

  const submittedAt = new Date();
  const confirmed = await Registration.create({
    user: captain,
    participant: captain,
    event,
    entryType: 'Individual',
    divisionSnapshot: 'A',
    submittedAt,
    confirmedAt: submittedAt,
    registeredAt: submittedAt,
    registrationStatus: 'Registered',
    status: 'Confirmed'
  });
  confirmed.status = 'Withdrawn';
  confirmed.registrationStatus = 'Cancelled';
  confirmed.withdrawnAt = new Date();
  confirmed.cancelledAt = confirmed.withdrawnAt;
  await confirmed.save();
  const renewed = await Registration.create({
    user: captain,
    participant: captain,
    event,
    entryType: 'Individual',
    divisionSnapshot: 'A',
    submittedAt: new Date(submittedAt.getTime() + 1_000),
    confirmedAt: new Date(submittedAt.getTime() + 1_000),
    registeredAt: new Date(submittedAt.getTime() + 1_000),
    registrationStatus: 'Registered',
    status: 'Confirmed'
  });
  assert.notEqual(String(confirmed.id), String(renewed.id));
  assert.equal(await Registration.countDocuments({ participant: captain.id, event: event.id }), 2);
  const teamEntry = await Registration.create({
    event,
    team,
    entryType: 'Team',
    originalCaptain: captain,
    originalTeamRoster: [
      { participant: captain, name: captain.name, university: captain.university, division: captain.division },
      { participant: member, name: member.name, university: member.university, division: member.division }
    ],
    divisionSnapshot: 'A',
    submittedAt,
    confirmedAt: submittedAt,
    status: 'Confirmed'
  });
  assert.equal(teamEntry.originalTeamRoster.length, 2);
  assert.equal(String(teamEntry.originalCaptain._id), String(captain.id));
  await assert.rejects(
    Registration.create({
      event,
      team: otherTeam,
      entryType: 'Team',
      originalCaptain: captain,
      originalTeamRoster: [
        { participant: captain, name: captain.name, university: captain.university, division: captain.division },
        { participant: member, name: member.name, university: member.university, division: member.division }
      ],
      divisionSnapshot: 'A',
      submittedAt,
      confirmedAt: submittedAt,
      status: 'Confirmed'
    }),
    (error) => error.code === 11000
  );

  const invitationNotification = await createNotification({
    recipientId: captain.id,
    notificationType: 'TeamInvitation',
    title: 'Invitation received',
    message: 'A team invited you.',
    eventId: event.id,
    teamId: team.id,
    dedupeKey: 'foundation-invitation-notice'
  });
  const duplicateNotification = await createNotification({
    recipientId: captain.id,
    notificationType: 'TeamInvitation',
    title: 'Duplicate should not replace original',
    message: 'A duplicate action was retried.',
    eventId: event.id,
    teamId: team.id,
    dedupeKey: 'foundation-invitation-notice'
  });
  assert.equal(String(duplicateNotification._id), String(invitationNotification._id));
  assert.equal(duplicateNotification.title, 'Invitation received');
  await createNotification({
    recipientId: secondUser.id,
    notificationType: 'RegistrationConfirmed',
    title: 'Registration confirmed',
    message: 'Your entry is confirmed.'
  });
  const captainNotifications = await listNotificationsForUser(captain.id);
  assert.equal(captainNotifications.length, 1);
  assert.equal(captainNotifications[0].recipient.toString(), captain.id);
  await assert.rejects(markNotificationRead(captainNotifications[0].id, secondUser.id), { status: 404 });
  const readNotification = await markNotificationRead(captainNotifications[0].id, captain.id);
  assert.equal(readNotification.isRead, true);
  assert.ok(readNotification.readAt);
  assert.equal((await listNotificationsForUser(captain.id, { readOnly: true })).length, 1);
  assert.equal(await Notification.countDocuments({ recipient: captain.id }), 1);

  const indexNames = async (model) => (await model.collection.indexes()).map(({ name }) => name);
  assert.ok((await indexNames(User)).includes('email_1'));
  assert.ok((await indexNames(Event)).includes('code_1'));
  assert.ok((await indexNames(Event)).includes('events_by_organizer_and_creation'));
  assert.ok((await indexNames(Event)).includes('events_by_publication_format_and_window'));
  assert.ok((await indexNames(Team)).includes('code_1'));
  assert.ok((await indexNames(TeamMembership)).includes('unique_active_participant_per_competition'));
  assert.ok((await indexNames(TeamInvitation)).includes('unique_outstanding_team_invitation'));
  assert.ok((await indexNames(TeamInvitation)).includes('unique_outstanding_competition_invitation_per_recipient'));
  assert.ok((await indexNames(Registration)).includes('unique_active_individual_event_entry'));
  assert.ok((await indexNames(Registration)).includes('unique_active_team_entry_per_participant_event'));
  assert.ok((await indexNames(Registration)).includes('entries_by_event_waitlist_priority'));
  assert.ok((await indexNames(Registration)).includes('entries_by_event_waitlist_stable_order'));
  assert.ok((await indexNames(Notification)).includes('recipient_1_isRead_1_createdAt_-1'));
  assert.ok((await indexNames(Notification)).includes('unique_notification_dedupe_key'));
});
