import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

// The rules used to live at /rules on the old site; they are now part of the about page.
export const GET: RequestHandler = () => redirect(301, '/about#rules');
