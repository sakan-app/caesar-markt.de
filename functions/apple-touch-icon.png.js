import { renderPng, iconResponse } from "./_shared/site-icons.js";
export async function onRequest() { return iconResponse(await renderPng(180), "image/png"); }
