// Sample "My day" data for testing without the server.
//
// fetchDay() returns this when VITE_DAY_MOCK=1 or when the page URL has
// ?mock=day. The numbers match the week of Monday 2026-12-21, with a
// leave day on Friday 25 December.

import type { DayResponse, DayRow, DayRowDaily } from './day'

// Monday to Sunday. The detail page hides Saturday and Sunday when they have no hours.
const DATES = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']

// Hours logged on Monday. Every other day is 0.
function week(monday: number | null): DayRowDaily[] {
  return DATES.map((date, i) => ({ date, logged: i === 0 ? monday : 0 }))
}

const rows: DayRow[] = [
  {
    id: 'bampfa', label: 'BAMPFA', group: 'project', target: 16, kind: 'allocated',
    logged: 0, remaining: 16, loggedToday: 0, daily: week(0),
  },
  {
    id: 'credit-karma', label: 'Credit Karma', group: 'project', target: 4, kind: 'allocated',
    logged: 1, remaining: 3, loggedToday: 1, daily: week(1),
  },
  {
    id: 'czi', label: 'CZI (3 projects)', group: 'project', target: 6.4, kind: 'allocated',
    logged: 0, remaining: 6.4, loggedToday: 0, daily: week(0),
  },
  {
    id: 'company-internal', label: 'Company/Internal', group: 'overhead', target: 4, kind: 'planned',
    logged: 0.3, remaining: 3.7, loggedToday: 0.3, daily: week(0.3),
  },
  {
    // Target and logged are both 0, so the dashboard hides this row.
    id: 'unplanned', label: 'Unplanned', group: 'overhead', target: 0, kind: 'planned',
    logged: 0, remaining: 0, loggedToday: 0, daily: week(0),
  },
  {
    id: 'investments', label: 'Investments', group: 'investment', target: 1.5, kind: 'planned',
    logged: 0, remaining: 1.5, loggedToday: 0, daily: week(0),
  },
]

export const MOCK_DAY: DayResponse = {
  weekStart: '2026-12-21',
  timeZone: 'America/Los_Angeles',
  today: '2026-12-21',
  snapshotAt: '2026-12-21T13:00:00Z',
  hoursAt: '2026-12-21T14:47:00Z', // 6:47a in Los Angeles
  stale: false,
  rows,
  totals: { target: 31.9, logged: 1.3, remaining: 30.6 },
  day: {
    date: '2026-12-21',
    working: true,
    loggedHours: 1.3,
    hoursLeft: 7.7,
    events: [
      { date: '2026-12-21', start: '09:30', end: '10:00', title: 'Team sync', category: 'meeting', rsvp: 'accepted' },
      { date: '2026-12-21', start: '11:00', end: '11:30', title: 'BAMPFA standup', category: 'client', rsvp: 'accepted' },
      { date: '2026-12-21', start: '13:00', end: '13:30', title: 'Credit Karma check-in', category: 'client', rsvp: 'tentative' },
      { date: '2026-12-21', start: '15:00', end: '16:00', title: 'Brand workshop', category: 'meeting', rsvp: 'needsAction' },
      { date: '2026-12-21', start: '16:30', end: '17:00', title: '1:1 with Sam', category: 'meeting', rsvp: 'accepted' },
    ],
  },
  warnings: [],
  leaveDates: ['2026-12-25'],
  // Two meetings with no answer: one today, one tomorrow.
  needsReply: [
    { date: '2026-12-21', start: '15:00', end: '16:00', title: 'Brand workshop' },
    { date: '2026-12-22', start: '13:00', end: '14:00', title: 'CZI kickoff' },
  ],
  needsReplyCount: 2,
}
