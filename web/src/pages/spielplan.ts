// Old address of the schedule: the schedule and the table now share /spiele.
import type { APIRoute } from 'astro';
export const GET: APIRoute = ({ redirect }) => redirect('/spiele', 301);
