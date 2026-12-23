import { BADGES, pin } from './badges.js';
const make = (tag, ...kids) => { const e = document.createElement(tag); e.append(...kids); return e; };
document.querySelector('#badges').replaceChildren(...Object.entries(BADGES).map(([id, [name, what, how]]) => make('li', pin(id), make('span', make('strong', name), make('span', what), make('small', how)))));
