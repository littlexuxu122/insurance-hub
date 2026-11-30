import {storage} from '../storage.js';
export default {async fetch(request,env){
 const reply=(v,s=200)=>Response.json(v,{status:s});
 try{return await storage(request,env,{id:request.headers.get('x-test-user')},r=>r.json(),reply)}catch(e){return reply({error:e.message},e.status||500)}
}};
