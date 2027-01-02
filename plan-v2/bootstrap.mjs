import {initDocsBrowserAuth} from './iphone-page/docs-browser-auth.mjs';
let config=null;try{config=(await import('../config.mjs')).config;}catch{}
globalThis.TRIAL_DOCS_SESSION=await initDocsBrowserAuth({config,allowedHash:"37ebdf54b745db5a80ceebde721c96f2d7a338a214e7f544042e10311ce09263",title:"JFriends_全19種類受け渡し検証_架空データ"});
await import('./iphone-page/shell.mjs');
