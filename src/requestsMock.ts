// Sample Teamwork requests for testing without the server.
//
// fetchTeamworkRequests() returns this when VITE_DAY_MOCK=1 or when the
// page URL has ?mock=day, the same switch as the My day mock. The data
// uses the answer shape of GET /api/teamwork/requests. The items are
// sorted oldest first, as the server sorts them. The names and texts
// are example data.

import type { RequestsResponse } from './requests'

export const MOCK_REQUESTS: RequestsResponse = {
  ok: true,
  fetchedAt: '2026-12-21T14:47:00Z',
  windowDays: 7,
  count: 3,
  items: [
    {
      id: 'c-1001',
      taskId: 't-501',
      project: 'Credit Karma',
      task: 'Table scroll on phones',
      from: 'Haley',
      at: '2026-12-16T18:20:00Z',
      ageDays: 5,
      text:
        'Hi Ames, the comparison table is cut off on a 375px wide phone. ' +
        'Can you tell me if we should scroll the table sideways or stack the columns? ' +
        'I need your answer before I start on the build.',
      url: 'https://example.teamwork.com/app/tasks/501?c=1001',
    },
    {
      id: 'c-1002',
      taskId: 't-502',
      project: 'BAMPFA',
      task: 'Footer links on mobile',
      from: 'Marta',
      at: '2026-12-18T22:05:00Z',
      ageDays: 3,
      text: 'The footer links wrap onto three lines on mobile. Do you want the shorter link names from the design file?',
      url: 'https://example.teamwork.com/app/tasks/502?c=1002',
    },
    {
      id: 'c-1003',
      taskId: 't-503',
      project: 'CZI',
      task: 'Hero image crop',
      from: 'Priya',
      at: '2026-12-21T16:10:00Z',
      ageDays: 0,
      text: 'Which crop should we use for the hero image on tablets, the wide one or the square one?',
      url: 'https://example.teamwork.com/app/tasks/503?c=1003',
    },
  ],
  warnings: [],
}

// The text that the mock mode uses in place of a spoken reply. The
// simulator has no spoken audio, so the reply flow uses this text. It has
// two sentences.
export const MOCK_VOICE_TRANSCRIPT =
  "Let's stack the columns on phones. I will update the task today."
