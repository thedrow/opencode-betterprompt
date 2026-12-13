"use strict";Object.defineProperties(exports,{__esModule:{value:!0},[Symbol.toStringTag]:{value:"Module"}});const i=require("solid-js/web"),R=require("@opencode/plugin/gui"),g=require("solid-js"),ne=require("@opencode/plugin/rpc"),se={teh:"the",hte:"the",thier:"their",recieve:"receive",recieved:"received",recieving:"receiving",seperate:"separate",definately:"definitely",occured:"occurred",wierd:"weird",adn:"and",waht:"what",jsut:"just",alot:"a lot",untill:"until",becuase:"because",beacuse:"because",freind:"friend",tommorow:"tomorrow",togehter:"together",neccessary:"necessary",accross:"across",agressive:"aggressive",apparant:"apparent",begining:"beginning",calender:"calendar",comitted:"committed",concensus:"consensus",dependancy:"dependency",existense:"existence",foriegn:"foreign",gaurd:"guard",happend:"happened",immediatly:"immediately",independant:"independent",knowlege:"knowledge",liesure:"leisure",maintenence:"maintenance",occassion:"occasion",persistant:"persistent",priviledge:"privilege",questionaire:"questionnaire",recomend:"recommend",refered:"referred",relevent:"relevant",responsability:"responsibility",succesful:"successful",sucess:"success",threshhold:"threshold",wich:"which",micheal:"michael",autocorect:"autocorrect",dont:"don't",doesnt:"doesn't",isnt:"isn't",wasnt:"wasn't",wouldnt:"wouldn't",couldnt:"couldn't",shouldnt:"shouldn't",youre:"you're",theyre:"they're",thats:"that's"},H=new Set(`opencode subq savant omer npm npx bun deno nodejs typescript javascript tsx jsx json jsonc yaml toml
  markdown repo repos config configs async await subagent subagents serde tokio rustc cargo clippy nix nixos
  flake flakes systemd api apis url urls uri http https ssh tls cli tui gui sdk mcp llm llms tokenizer
  embeddings prompt prompts webhook webhooks backend frontend kebab camelcase snakecase runtime filesystem
  workflow workflows namespace namespaces parameterized serialize deserialize idempotent boolean struct enum
  impl const var fn stdin stdout stderr regex glob diff commit rebase cherrypick worktree worktrees mergebase
  upstream gitignore dotfiles linux macos windows bash zsh fish powershell vim neovim emacs vscode jetbrains
  github gitlab bitbucket kubernetes docker podman terraform ansible grafana prometheus postgres postgresql
  mysql sqlite redis mongodb kafka rabbitmq elasticsearch nginx apache oauth jwt csrf xss cors dns tcp udp
  ipv4 ipv6 localhost sudo chmod chown grep sed awk curl wget jq tmux sshd cron systemctl journalctl pacman
  apt brew pip venv pyenv conda pytest vitest jest mocha eslint prettier webpack vite esbuild rollup babel
  tsconfig packagejson readme changelog lockfile monorepo polyrepo upstreams downstreams dedupe dedup
  prefill prefilled rerank reranker quantize quantized tokenize tokenized chunking embeddings llm
  anthropic openai gemini claude gpt llama mistral subquadratic`.split(/\s+/).filter(Boolean)),ie=/[A-Za-z][A-Za-z'’-]*/g;function oe(t){const r=[],o=l=>{for(const p of t.matchAll(l)){const a=p.index??0;r.push([a,a+p[0].length])}};return o(/`[^`]*`/g),o(/(?:https?|ftp):\/\/\S+/g),o(/(?:^|\s)[~./][^\s]*/g),o(/\S*[/\\]\S*/g),o(/\S*[0-9_]\S*/g),o(/@\S+/g),o(/\b\w+\.\w+\b/g),r}function ae(t,r,o){return o.some(([l,p])=>t<p&&r>l)}function Y(t,r){return t.length>1&&t===t.toUpperCase()?r.toUpperCase():t[0]===t[0]?.toUpperCase()?r[0]?.toUpperCase()+r.slice(1):r}function ce(t,r){const o=t.length+1,l=r.length+1,p=Array.from({length:o},(a,c)=>{const m=new Array(l).fill(0);return m[0]=c,m});for(let a=0;a<l;a++)p[0][a]=a;for(let a=1;a<o;a++)for(let c=1;c<l;c++){const m=t[a-1]===r[c-1]?0:1;p[a][c]=Math.min(p[a-1][c]+1,p[a][c-1]+1,p[a-1][c-1]+m),a>1&&c>1&&t[a-1]===r[c-2]&&t[a-2]===r[c-1]&&(p[a][c]=Math.min(p[a][c],p[a-2][c-2]+1))}return p[o-1][l-1]}function le(t,r){const o=t.toLowerCase();let l,p=Number.POSITIVE_INFINITY;for(const c of r){if(!/^[A-Za-z']+$/.test(c))continue;const m=ce(o,c.toLowerCase());m<p&&(l=c,p=m)}if(!l)return;const a=o.length>=7&&l.toLowerCase().slice(0,3)===o.slice(0,3)?2:1;return p<=a?l:void 0}function de(t,r){const o=oe(t),l=r.allow?new Set([...H,...[...r.allow].map(x=>x.toLowerCase())]):H,a=!r.mapOnly&&r.suggest&&/^[\x00-\x7F]*$/.test(t)?r.suggest(t):new Map,c=[];for(const x of t.matchAll(ie)){const h=x[0],w=x.index??0,_=w+h.length;if(ae(w,_,o))continue;const z=h.toLowerCase().replace(/’/g,"'"),N=se[z];if(N){c.push({start:w,end:_,text:Y(h,N)});continue}if(l.has(z))continue;const n=/[A-Z]/.test(h);if(n&&!(w===0||/[.!?:;]\s*$/.test(t.slice(0,w)))||h.length<3)continue;const b=le(h,a.get(w)??[]);b&&b.toLowerCase()!==z&&(n&&b[0].toLowerCase()!==h[0].toLowerCase()||c.push({start:w,end:_,text:Y(h,b)}))}let m=t;for(const x of c.sort((h,w)=>w.start-h.start))m=m.slice(0,x.start)+x.text+m.slice(x.end);return m}function ue(t,r={}){if(!t||t.length>2e4)return t;let o=!1;return t.split(`
`).map(l=>/^\s*(?:```|~~~)/.test(l)?(o=!o,l):o?l:de(l,r)).join(`
`)}function pe(t,r){let o=0;const l=Math.min(t.length,r.length);for(;o<l&&t[o]===r[o];)o++;return r.slice(o).trimStart()}const ge=ne.Rpc.define({id:"writeassist.complete",methods:{complete:{input:{type:"object",properties:{mode:{type:"string",enum:["word","paragraph","prompt"]},text:{type:"string"},count:{type:"integer",minimum:1,maximum:6},hint:{type:"string"},model:{type:"object",properties:{providerID:{type:"string"},modelID:{type:"string"},variant:{type:"string"}},required:["providerID","modelID"]}},required:["mode","text"]},output:{type:"object",properties:{suggestions:{type:"array",items:{type:"string"}}},required:["suggestions"]}}},events:{}});var me=i.template("<span class=writeassist-muted>Thinking…"),fe=i.template("<span class=writeassist-error>"),he=i.template("<span class=writeassist-muted>/"),we=i.template("<div class=writeassist-muted>Check `quickModel` / `smartModel` in the plugin options, or press Ctrl+. to retry."),be=i.template("<div class=writeassist-preview>"),xe=i.template('<div class=writeassist-panel><div class=writeassist-head><span class=writeassist-badge></span><span class=writeassist-grow></span><span class="writeassist-muted writeassist-hint">Tab / Shift+Tab · Enter accept · Ctrl+. retry · Esc close</span><button class=writeassist-button title="Previous suggestion">‹</button><button class=writeassist-button title="Next suggestion">›</button><button class=writeassist-button title=Regenerate>↻</button><button class=writeassist-button title=Close>×</button></div><div class=writeassist-cards>'),ve=i.template("<button class=writeassist-card><span class=writeassist-index></span><span class=writeassist-text>");const ye={open:!1,mode:"word",auto:!1,loading:!1,suggestions:[],index:0,base:""},ke=`
.writeassist-panel {
  width: min(960px, calc(100% - 24px));
  margin: 0 auto 6px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  line-height: 1.4;
  color: CanvasText;
  background: color-mix(in srgb, Canvas 92%, transparent);
  border: 1px solid color-mix(in srgb, CanvasText 18%, transparent);
  border-radius: 10px;
  box-shadow: 0 6px 24px rgb(0 0 0 / 0.18);
  backdrop-filter: blur(12px);
}
.writeassist-head { display: flex; align-items: center; gap: 8px; min-height: 20px; }
.writeassist-badge {
  padding: 1px 7px;
  border-radius: 999px;
  font-weight: 600;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  background: color-mix(in srgb, CanvasText 10%, transparent);
}
.writeassist-muted { opacity: 0.62; }
.writeassist-error { color: #e5484d; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 48ch; }
.writeassist-grow { flex: 1; }
.writeassist-hint { white-space: nowrap; }
.writeassist-button {
  all: unset;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 6px;
  opacity: 0.75;
  font-size: 13px;
}
.writeassist-button:hover { background: color-mix(in srgb, CanvasText 10%, transparent); opacity: 1; }
.writeassist-cards { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 2px; }
.writeassist-card {
  all: unset;
  cursor: pointer;
  display: flex;
  gap: 6px;
  align-items: flex-start;
  min-width: 180px;
  max-width: 320px;
  flex: 1 0 auto;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, CanvasText 12%, transparent);
  background: color-mix(in srgb, CanvasText 3%, transparent);
}
.writeassist-card:hover { border-color: color-mix(in srgb, CanvasText 30%, transparent); }
.writeassist-card-active {
  border-color: color-mix(in srgb, #4c8dff 70%, CanvasText 10%);
  background: color-mix(in srgb, #4c8dff 12%, transparent);
}
.writeassist-index {
  flex: none;
  width: 16px;
  height: 16px;
  border-radius: 4px;
  display: grid;
  place-items: center;
  font-size: 10px;
  font-weight: 700;
  background: color-mix(in srgb, CanvasText 10%, transparent);
}
.writeassist-text {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  white-space: pre-wrap;
  word-break: break-word;
}
.writeassist-preview {
  max-height: 84px;
  overflow: auto;
  padding: 6px 8px;
  border-radius: 8px;
  white-space: pre-wrap;
  word-break: break-word;
  background: color-mix(in srgb, CanvasText 4%, transparent);
  opacity: 0.85;
}
`;function Ce(t){if(!t)return;const r=t.indexOf("/");if(!(r<=0||r===t.length-1))return{providerID:t.slice(0,r),modelID:t.slice(r+1)}}const $e=R.Plugin.define({setup(t){const r=e=>t.options?.[e],o=r("autoWord")!==!1,l=Math.max(250,Number(r("autoWordDelay"))||900),p=Math.max(200,Number(r("refreshDelay"))||700),a=r("allow"),c=Array.isArray(a)?a.filter(e=>typeof e=="string"):[],m=r("lang"),x=typeof m=="string"?m:void 0,h=r("mapOnly")===!0,w=r("quickModel"),_=r("smartModel"),z=typeof w=="string"?w:void 0,N=typeof _=="string"?_:void 0,[n,b]=g.createSignal(ye);let P=0,T,I;const M=()=>t.screen.current()?.composer;function F(e,s){T&&clearTimeout(T),T=setTimeout(()=>{T=void 0,e()},s)}function A(){P++,b(e=>({...e,open:!1,loading:!1,error:void 0,suggestions:[]}))}function J(e){const s=Number(r("count"));return Number.isFinite(s)&&s>0?Math.min(6,Math.trunc(s)):e==="paragraph"?2:3}function Q(e){const s=Ce(e==="prompt"?N:z);if(s)return s;const u=M()?.model();return u?{providerID:u.providerID,modelID:u.modelID,variant:u.variant}:void 0}async function q(e,s={}){const u=M();if(!u)return;const d=u.text();if(!d.trim())return;const y=s.auto===!0,L=y?1:J(e),k=++P;b({open:!0,mode:e,auto:y,loading:!0,suggestions:[],index:0,base:d});try{const C={mode:e,text:d,count:L,model:Q(e)},$=await t.client.rpc(ge).complete(C);if(k!==P)return;const E=Array.isArray($?.suggestions)?$.suggestions.filter(S=>typeof S=="string"&&S.trim().length>0):[];b(S=>({...S,loading:!1,suggestions:E,index:0,open:E.length>0}))}catch(C){if(k!==P)return;b($=>({...$,loading:!1,error:C instanceof Error?C.message:String(C)}))}}function W(e=g.untrack(n).index){const u=g.untrack(n).suggestions[e];if(!u)return;const d=M();d&&(I=u,d.setText(u),d.focus(),A())}function V(e){b(s=>({...s,index:e}))}function O(e){b(s=>s.suggestions.length>0?{...s,index:(s.index+e+s.suggestions.length)%s.suggestions.length}:s)}function Z(){const e=g.untrack(n);!e.open&&!e.error||q(e.mode,{auto:e.auto})}function G(){if(typeof document>"u")return!0;const e=document.activeElement;if(!e)return!0;if(e instanceof HTMLTextAreaElement||e instanceof HTMLInputElement)return e.selectionStart===e.value.length&&e.selectionEnd===e.value.length;const s=window.getSelection();if(!s||s.rangeCount===0)return!0;if(!s.isCollapsed)return!1;const u=s.getRangeAt(0);if(!e.contains(u.endContainer))return!0;const d=document.createRange();return d.selectNodeContents(e),u.compareBoundaryPoints(Range.END_TO_END,d)===0}function K(){const e=M();if(!e?.focused())return!1;const s=e.text();if(!s||/\s$/.test(s)||!/[A-Za-z'’-]$/.test(s)||!G())return!1;const u=ue(s,{allow:c,lang:x,mapOnly:h});return u===s?!1:(I=u+" ",e.setText(u+" "),A(),!0)}const v=e=>t.add(R.Command,e);v(()=>({id:"autocorrect-space",title:"Autocorrect the last word on space",section:"prompt",bind:"space",editable:!0,hidden:!0,run:()=>K()?void 0:!1})),v(()=>({id:"complete-word",title:"Complete word",section:"prompt",bind:"ctrl+space",editable:!0,run:()=>{q("word")}})),v(()=>({id:"complete-paragraph",title:"Complete paragraph",section:"prompt",bind:"ctrl+shift+space",editable:!0,run:()=>{q("paragraph")}})),v(()=>({id:"complete-prompt",title:"Complete prompt",section:"prompt",bind:"ctrl+alt+space",editable:!0,run:()=>{q("prompt")}})),v(()=>({id:"next-suggestion",title:"Next completion",section:"prompt",bind:"tab",editable:!0,hidden:!0,enabled:n().open&&n().suggestions.length>0,run:()=>O(1)})),v(()=>({id:"previous-suggestion",title:"Previous completion",section:"prompt",bind:"shift+tab",editable:!0,hidden:!0,enabled:n().open&&n().suggestions.length>0,run:()=>O(-1)})),v(()=>({id:"accept-suggestion",title:"Accept completion",section:"prompt",bind:"enter",editable:!0,hidden:!0,enabled:n().open&&n().suggestions.length>0,run:()=>W()})),v(()=>({id:"dismiss-suggestion",title:"Dismiss completion",section:"prompt",bind:"escape",editable:!0,hidden:!0,enabled:n().open,run:()=>A()})),v(()=>({id:"regenerate-suggestion",title:"Regenerate completion",section:"prompt",bind:"ctrl+.",editable:!0,hidden:!0,enabled:n().open||n().error!==void 0,run:()=>Z()}));function X(){return g.createEffect(g.on(()=>t.screen.current()?.composer.text()??"",e=>{if(I!==void 0&&e===I){I=void 0;return}const s=g.untrack(n);if(!e){s.open&&A();return}const u=M();if(u){if(/[\s`]$/.test(e)){s.open&&s.auto&&A();return}if(s.open){if(s.error!==void 0)return;F(()=>{const d=g.untrack(n);d.open&&d.base!==e&&q(d.mode,{auto:d.auto})},p);return}o&&u.focused()&&(e.length<2||!/[A-Za-z'’-]$/.test(e)||F(()=>{g.untrack(n).open||q("word",{auto:!0})},l))}},{defer:!0})),g.onCleanup(()=>{T&&clearTimeout(T)}),i.createComponent(ee,{})}function ee(){const e=()=>n().suggestions[n().index],s=()=>n().mode==="word"?"Word":n().mode==="paragraph"?"Paragraph":"Prompt",u=d=>n().mode!=="word"?d:pe(n().base,d)||d;return i.createComponent(g.Show,{get when(){return n().open||n().error!==void 0},get children(){var d=xe(),y=d.firstChild,L=y.firstChild,k=L.nextSibling,C=k.nextSibling,$=C.nextSibling,E=$.nextSibling,S=E.nextSibling,te=S.nextSibling,U=y.nextSibling;return i.insert(L,s,null),i.insert(L,()=>n().auto?" · auto":"",null),i.insert(y,i.createComponent(g.Show,{get when(){return n().loading},get children(){return me()}}),k),i.insert(y,i.createComponent(g.Show,{get when(){return n().error!==void 0},get children(){var f=fe();return i.insert(f,()=>n().error),i.effect(()=>i.setAttribute(f,"title",n().error)),f}}),k),i.insert(y,i.createComponent(g.Show,{get when(){return i.memo(()=>!n().loading&&n().error===void 0)()&&n().suggestions.length>0},get children(){var f=he(),D=f.firstChild;return i.insert(f,()=>n().index+1,D),i.insert(f,()=>n().suggestions.length,null),f}}),k),$.$$click=()=>O(-1),E.$$click=()=>O(1),S.$$click=()=>Z(),te.$$click=()=>A(),i.insert(d,i.createComponent(g.Show,{get when(){return i.memo(()=>n().error!==void 0)()&&n().suggestions.length===0},get children(){return we()}}),U),i.insert(U,i.createComponent(g.For,{get each(){return n().suggestions},children:(f,D)=>(()=>{var j=ve(),B=j.firstChild,re=B.nextSibling;return j.addEventListener("mouseenter",()=>V(D())),j.$$click=()=>W(D()),i.setAttribute(j,"title",f),i.insert(B,()=>D()+1),i.insert(re,()=>u(f)),i.effect(()=>j.classList.toggle("writeassist-card-active",D()===n().index)),j})()})),i.insert(d,i.createComponent(g.Show,{get when(){return e()},get children(){var f=be();return i.insert(f,e),f}}),null),d}})}t.add(R.Style,ke),t.add(R.Slot,{at:"window.bottom",render:()=>i.createComponent(X,{})})}});i.delegateEvents(["click"]);exports.default=$e;
