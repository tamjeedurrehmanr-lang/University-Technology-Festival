export function roleHome(role) {
  return ({
    Participant: '/participant',
    Organizer: '/organizer',
    Admin: '/admin',
    Judge: '/judge'
  })[role] || '/';
}
