import { renderIco, iconResponse } from "./_shared/site-icons.js";
export async function onRequest() { return iconResponse(await renderIco(), "image/x-icon"); }
