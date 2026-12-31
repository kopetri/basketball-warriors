// Old address of the table: it is a tab of /spiele now.
import type { APIRoute } from 'astro';
export const GET: APIRoute = ({ redirect }) => redirect('/spiele?ansicht=tabelle', 301);
