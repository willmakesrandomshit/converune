import {generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse} from '@simplewebauthn/server';
import type {DatabaseSync} from 'node:sqlite';
import {HttpError} from './lib.ts';

export function passkeys(db:DatabaseSync, origin:string) {
  const url = new URL(origin);
  if (url.origin !== origin || (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === 'localhost'))) throw Error('Set PASSKEY_ORIGIN to the exact HTTPS origin');
  const rpID = url.hostname;
  const pending = new Map<string,{binding:string,until:number}>();
  const invalid = () => new HttpError(401,'Passkey verification failed. Start again.');
  function issue(challenge:string,binding:string) {
    for (const [id,p] of pending) if (p.until <= Date.now()) pending.delete(id);
    if (pending.size >= 2048) throw new HttpError(429,'Try again later');
    pending.set(challenge,{binding,until:Date.now()+120000});
  }
  function take(challenge:string,binding:string) {
    const p = pending.get(challenge);
    pending.delete(challenge);
    if (!p || p.binding !== binding || p.until <= Date.now()) throw invalid();
    return {expectedChallenge:challenge,expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:true};
  }
  const list = (uid:string) => db.prepare('SELECT id,created_at AS createdAt FROM passkeys WHERE user_id=? ORDER BY created_at').all(uid) as {id:string,createdAt:number}[];
  return {
    list,
    async enrollment(uid:string,username:string,binding:string) {
      const options = await generateRegistrationOptions({rpName:'Converune',rpID,userID:new TextEncoder().encode(uid),userName:username,
        attestationType:'none',authenticatorSelection:{residentKey:'required',userVerification:'required'},
        excludeCredentials:list(uid).map(({id}) => ({id}))});
      issue(options.challenge,binding);
      return options;
    },
    async enroll(uid:string,binding:string,body:any,valid:()=>boolean) {
      const result = await verifyRegistrationResponse({...take(body.challenge,binding),response:body.response}).catch(() => {throw invalid();});
      if (!result.verified || !result.registrationInfo || !valid() || list(uid).length >= 10) throw invalid();
      const key = result.registrationInfo.credential;
      const added = db.prepare('INSERT OR IGNORE INTO passkeys VALUES(?,?,?,?,?)').run(key.id,uid,key.publicKey,key.counter,Date.now());
      if (!added.changes) throw invalid();
    },
    async loginOptions() {
      const options = await generateAuthenticationOptions({rpID,userVerification:'required'});
      issue(options.challenge,'login');
      return options;
    },
    async verify(body:any) {
      const expected = take(body.challenge,'login');
      const row = db.prepare('SELECT * FROM passkeys WHERE id=?').get(String(body.response?.id)) as any;
      if (!row || body.response?.response?.userHandle !== Buffer.from(row.user_id).toString('base64url')) throw invalid();
      const result = await verifyAuthenticationResponse({...expected,response:body.response,
        credential:{id:row.id,publicKey:new Uint8Array(row.public_key),counter:row.counter}}).catch(() => {throw invalid();});
      if (!result.verified || !db.prepare('UPDATE passkeys SET counter=? WHERE id=? AND user_id=? AND counter=?').run(result.authenticationInfo.newCounter,row.id,row.user_id,row.counter).changes) throw invalid();
      return row.user_id;
    }
  };
}
