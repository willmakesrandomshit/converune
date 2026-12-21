// Inject a signed-in Converune REST client (method, path, body) and dispatch
// parsed WebSocket events. Works in Node and in web runtimes.
const part = encodeURIComponent;
export class ConveruneBot {
  #request;
  #handlers = new Map();
  constructor(request) { this.#request = request; }
  on(kind, name, handler) {
    this.#handlers.set(kind+':'+name,handler);
    return this;
  }
  register(botId, command) { return this.#request('POST',`/bots/${part(botId)}/commands`,command); }
  remove(botId,name) { return this.#request('DELETE',`/bots/${part(botId)}/commands/${part(name)}`); }
  send(channelId,content,components=[]) {
    return this.#request('POST',`/channels/${part(channelId)}/messages`,{content,components,nonce:crypto.randomUUID()});
  }
  async dispatch(event) {
    if (event.type !== 'interaction') return false;
    const handler = this.#handlers.get(event.kind+':'+(event.command ?? event.customId));
    if (!handler) return false;
    const reply = content => this.#request('POST',`/interactions/${part(event.id)}/reply`,{content});
    const send = (text,components) => this.send(event.channelId,text,components);
    // Answer a command or button with a form: {id,title,fields:[{id,label,long,required,max,value}]}
    const form = spec => this.#request('POST',`/interactions/${part(event.id)}/form`,spec);
    // Answer kind 'autocomplete' within 2.5 seconds
    const suggest = choices => this.#request('POST',`/interactions/${part(event.id)}/suggest`,{choices});
    await handler({event,reply,send,form,suggest});
    return true;
  }
}
