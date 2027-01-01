import { z } from 'zod';

// The server's security policy forbids building code from text, which zod tries when the first schema is made.
z.config({ jitless: true });
