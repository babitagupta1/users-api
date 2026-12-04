
import { unauthorized } from '../utils/http-error.js';

// Checks Bearer access token and Redis denylist.
export function createAuthenticate(tokenService) {
  return async function authenticate(req, res, next) {
    const [scheme, token] = (req.get('authorization') ?? '').split(' ');

    if (!/^Bearer$/i.test(scheme) || !token) {
      res.set('WWW-Authenticate', 'Bearer');
      return next(unauthorized('Missing Bearer access token'));
    }

    try {
      const user = tokenService.verifyAccessToken(token);

      if (await tokenService.isAccessTokenDenied(user.jti)) {
        throw unauthorized('Access token revoked');
      }

      req.user = {
        id: user.id,
        role: user.role,
      };

      next();
    } catch (err) {
      res.set('WWW-Authenticate', 'Bearer error="invalid_token"');
      next(err);
    }
  };
}
