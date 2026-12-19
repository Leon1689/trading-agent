import { handle } from './receipt';

// No proxied routes, remote account requests, login or client JavaScript.
export default {
  fetch(request: Request, env: Cloudflare.Env): Promise<Response> {
    return handle(request,env.DB);
  }
};
