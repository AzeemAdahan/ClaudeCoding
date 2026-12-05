// The engine fills req.cookies itself from its own cookie jar.
export default function cookieParser() { return (_req: any, _res: any, next: () => void) => next(); }
