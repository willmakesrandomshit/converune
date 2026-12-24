// How many people are on Converune, kept up to date while the page is open. Stays hidden if the server cannot say.
const BASE = document.querySelector('meta[name=base]').content, $ = (id) => document.getElementById(id);
async function refresh() {
  if (document.hidden) return;
  const r = await fetch(BASE + '/api/people').catch(() => null); if (!r?.ok) return;
  const { people } = await r.json().catch(() => ({})); if (!Number.isInteger(people) || people < 1) return;
  $('peopleCount').textContent = people.toLocaleString('en-GB'); $('peopleWord').textContent = (people === 1 ? 'person is' : 'people are') + ' on Converune';
  $('people').hidden = false;
}
refresh(); setInterval(refresh, 30_000); document.addEventListener('visibilitychange', refresh);
