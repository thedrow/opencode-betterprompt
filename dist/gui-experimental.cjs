"use strict";Object.defineProperties(exports,{__esModule:{value:!0},[Symbol.toStringTag]:{value:"Module"}});const n=require("solid-js/web"),V=require("@opencode/plugin/gui"),f=require("solid-js"),Ye=require("@opencode/plugin/rpc"),Je={teh:"the",hte:"the",thier:"their",recieve:"receive",recieved:"received",recieving:"receiving",reicive:"receive",reicived:"received",reiciving:"receiving",reiceve:"receive",recive:"receive",receve:"receive",recevie:"receive",beleive:"believe",beleived:"believed",acheive:"achieve",acheived:"achieved",percieve:"perceive",concieve:"conceive",decieve:"deceive",feild:"field",yeild:"yield",sheild:"shield",wieght:"weight",seperate:"separate",definately:"definitely",occured:"occurred",wierd:"weird",adn:"and",waht:"what",jsut:"just",alot:"a lot",untill:"until",becuase:"because",beacuse:"because",freind:"friend",tommorow:"tomorrow",togehter:"together",neccessary:"necessary",accross:"across",agressive:"aggressive",apparant:"apparent",begining:"beginning",calender:"calendar",comitted:"committed",concensus:"consensus",dependancy:"dependency",existense:"existence",foriegn:"foreign",gaurd:"guard",happend:"happened",immediatly:"immediately",independant:"independent",knowlege:"knowledge",liesure:"leisure",maintenence:"maintenance",occassion:"occasion",persistant:"persistent",priviledge:"privilege",questionaire:"questionnaire",recomend:"recommend",refered:"referred",relevent:"relevant",responsability:"responsibility",succesful:"successful",sucess:"success",threshhold:"threshold",wich:"which",micheal:"michael",autocorect:"autocorrect",dont:"don't",doesnt:"doesn't",isnt:"isn't",wasnt:"wasn't",wouldnt:"wouldn't",couldnt:"couldn't",shouldnt:"shouldn't",youre:"you're",theyre:"they're",thats:"that's"},xe=new Set(`opencode subq savant omer npm npx bun deno nodejs typescript javascript tsx jsx json jsonc yaml toml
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
  anthropic openai gemini claude gpt llama mistral subquadratic`.split(/\s+/).filter(Boolean)),Ge=/[A-Za-z][A-Za-z'’-]*/g;function Xe(r){const i=[],a=l=>{for(const g of r.matchAll(l)){const d=g.index??0;i.push([d,d+g[0].length])}};return a(/`[^`]*`/g),a(/(?:https?|ftp):\/\/\S+/g),a(/(?:^|\s)[~./][^\s]*/g),a(/\S*[/\\]\S*/g),a(/\S*[0-9_]\S*/g),a(/@\S+/g),a(/\b\w+\.\w+\b/g),i}function et(r,i,a){return a.some(([l,g])=>r<g&&i>l)}function ye(r,i){return r.length>1&&r===r.toUpperCase()?i.toUpperCase():r[0]===r[0]?.toUpperCase()?i[0]?.toUpperCase()+i.slice(1):i}function tt(r,i){const a=r.length+1,l=i.length+1,g=Array.from({length:a},(d,m)=>{const w=new Array(l).fill(0);return w[0]=m,w});for(let d=0;d<l;d++)g[0][d]=d;for(let d=1;d<a;d++)for(let m=1;m<l;m++){const w=r[d-1]===i[m-1]?0:1;g[d][m]=Math.min(g[d-1][m]+1,g[d][m-1]+1,g[d-1][m-1]+w),d>1&&m>1&&r[d-1]===i[m-2]&&r[d-2]===i[m-1]&&(g[d][m]=Math.min(g[d][m],g[d-2][m-2]+1))}return g[a-1][l-1]}function nt(r,i){const a=r.toLowerCase();let l,g=Number.POSITIVE_INFINITY;for(const m of i){if(!/^[A-Za-z']+$/.test(m))continue;const w=tt(a,m.toLowerCase());w<g&&(l=m,g=w)}if(!l)return;const d=a.length>=7&&l.toLowerCase().slice(0,3)===a.slice(0,3)?2:1;return g<=d?l:void 0}function rt(r,i){const a=Xe(r),l=i.allow?new Set([...xe,...[...i.allow].map(T=>T.toLowerCase())]):xe,d=!i.mapOnly&&i.suggest&&/^[\x00-\x7F]*$/.test(r)?i.suggest(r):new Map,m=[];for(const T of r.matchAll(Ge)){const k=T[0],$=T.index??0,P=$+k.length;if(et($,P,a))continue;const I=k.toLowerCase().replace(/’/g,"'"),F=Je[I];if(F){m.push({start:$,end:P,text:ye(k,F)});continue}if(l.has(I))continue;const Z=/[A-Z]/.test(k);if(Z&&!($===0||/[.!?:;]\s*$/.test(r.slice(0,$)))||k.length<3)continue;const D=nt(k,d.get($)??[]);D&&D.toLowerCase()!==I&&(Z&&D[0].toLowerCase()!==k[0].toLowerCase()||m.push({start:$,end:P,text:ye(k,D)}))}let w=r;for(const T of m.sort((k,$)=>$.start-k.start))w=w.slice(0,T.start)+T.text+w.slice(T.end);return w}function it(r,i={}){if(!r||r.length>2e4)return r;let a=!1;return r.split(`
`).map(l=>/^\s*(?:```|~~~)/.test(l)?(a=!a,l):a?l:rt(l,i)).join(`
`)}function ot(r,i){let a=0;const l=Math.min(r.length,i.length);for(;a<l&&r[a]===i[a];)a++;return i.slice(a).trimStart()}function N(r){if(!r)return;const i=r.indexOf("/");if(!(i<=0||i===r.length-1))return{providerID:r.slice(0,i),modelID:r.slice(i+1)}}function st(r){return`${r.providerID}/${r.modelID}${r.variant?`#${r.variant}`:""}`}function at(r){const i=new Set,a=[];for(const l of r){if(!l?.providerID||!l.modelID)continue;const g=st(l);i.has(g)||(i.add(g),a.push(l))}return a}const ke=Ye.Rpc.define({id:"writeassist.complete",methods:{complete:{input:{type:"object",properties:{mode:{type:"string",enum:["word","paragraph","prompt"]},text:{type:"string"},count:{type:"integer",minimum:1,maximum:6},hint:{type:"string"},models:{type:"array",items:{type:"object",properties:{providerID:{type:"string"},modelID:{type:"string"},variant:{type:"string"}},required:["providerID","modelID"]}},model:{type:"object",properties:{providerID:{type:"string"},modelID:{type:"string"},variant:{type:"string"}},required:["providerID","modelID"]}},required:["mode","text"]},output:{type:"object",properties:{suggestions:{type:"array",items:{type:"string"}},model:{type:"object",properties:{providerID:{type:"string"},modelID:{type:"string"},variant:{type:"string"}},required:["providerID","modelID"]}},required:["suggestions"]}},correct:{input:{type:"object",properties:{text:{type:"string"},lang:{type:"string"}},required:["text"]},output:{type:"object",properties:{text:{type:"string"}},required:["text"]}}},events:{}});var lt=n.template("<button class=writeassist-button>Model settings"),ct=n.template("<div class=writeassist-notice><span>"),dt=n.template("<span class=writeassist-spinner>"),ut=n.template("<span class=writeassist-muted>"),pt=n.template("<span class=writeassist-error>"),mt=n.template("<span class=writeassist-muted>/"),ft=n.template('<span class="writeassist-muted writeassist-model">via '),gt=n.template("<div class=writeassist-muted>Check `quickModel` / `smartModel` in the plugin options, or press Ctrl+. to retry."),ht=n.template("<div class=writeassist-preview>"),bt=n.template('<div class=writeassist-panel><div class=writeassist-head><span class=writeassist-badge> · </span><span class=writeassist-grow></span><span class="writeassist-keys writeassist-muted"><span><kbd>Tab</kbd><kbd>Shift+Tab</kbd> next</span><span><kbd>Enter</kbd> accept</span><span><kbd>Ctrl+.</kbd> retry</span><span><kbd>Alt+.</kbd><kbd>Alt+,</kbd> effort</span><span><kbd>Esc</kbd> close</span></span><button class=writeassist-button title="Previous suggestion (Shift+Tab)">‹</button><button class=writeassist-button title="Next suggestion (Tab)">›</button><button class=writeassist-button title="Regenerate (Ctrl+.)">↻</button><button class=writeassist-button title="Close (Esc)">×</button></div><div class=writeassist-cards>'),wt=n.template("<button class=writeassist-card><span class=writeassist-index></span><span class=writeassist-text>"),vt=n.template("<div class=writeassist-settings-list><div>Quick: </div><div>Smart: </div><div>Local: </div><div>Fallbacks: "),xt=n.template('<div class=writeassist-settings-list><div>Install Ollama, then pull a tiny model:</div><code>ollama pull qwen2.5:0.5b</code><div>Then set <code>localModels</code> to <code>["ollama/qwen2.5:0.5b"]</code>.</div><div class=writeassist-settings-actions><button class=writeassist-button>Browse models</button><button class=writeassist-button>OpenCode models'),yt=n.template("<div class=writeassist-settings-list><div>");const $e=[{name:"low",model:"quick",count:1},{name:"medium",model:"quick",count:3},{name:"high",model:"smart",count:5}];function kt(r){if(!Array.isArray(r)||r.length===0)return $e;const i=[];for(const a of r){if(typeof a=="string"&&a.trim()){i.push({name:a.trim()});continue}if(!a||typeof a!="object")continue;const l=a,g=typeof l.name=="string"&&l.name.trim()?l.name.trim():`level ${i.length+1}`,d=typeof l.model=="string"&&l.model?l.model:void 0,m=typeof l.variant=="string"&&l.variant?l.variant:void 0,w=Number(l.count);i.push({name:g,model:d,variant:m,count:Number.isFinite(w)&&w>0?Math.min(6,Math.trunc(w)):void 0})}return i.length>0?i:$e}const $t={open:!1,mode:"word",auto:!1,loading:!1,suggestions:[],index:0,base:""},Ct=`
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
.writeassist-keys {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 4px 10px;
  white-space: nowrap;
}
.writeassist-keys > span { display: inline-flex; align-items: center; gap: 3px; }
.writeassist-keys kbd {
  font: inherit;
  font-size: 10px;
  line-height: 1.6;
  padding: 0 4px;
  border-radius: 4px;
  border: 1px solid color-mix(in srgb, CanvasText 22%, transparent);
  background: color-mix(in srgb, CanvasText 6%, transparent);
}
.writeassist-spinner {
  width: 11px;
  height: 11px;
  border-radius: 50%;
  border: 2px solid color-mix(in srgb, CanvasText 20%, transparent);
  border-top-color: CanvasText;
  animation: writeassist-spin 0.8s linear infinite;
}
@keyframes writeassist-spin {
  to { transform: rotate(360deg); }
}
.writeassist-grow { flex: 1; }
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
.writeassist-notice {
  width: fit-content;
  margin: 0 auto 6px;
  padding: 4px 12px;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: CanvasText;
  background: color-mix(in srgb, Canvas 92%, transparent);
  border: 1px solid color-mix(in srgb, CanvasText 18%, transparent);
  border-radius: 999px;
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.16);
  backdrop-filter: blur(12px);
}
.writeassist-model {
  max-width: 30ch;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.writeassist-settings-list { display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.writeassist-settings-list code {
  font-size: 11px;
  padding: 1px 4px;
  border-radius: 4px;
  background: color-mix(in srgb, CanvasText 8%, transparent);
}
.writeassist-settings-actions { display: flex; gap: 6px; }
`,St=V.Plugin.define({setup(r){const i=e=>r.options?.[e],a=i("autoWord")!==!1,l=Math.max(250,Number(i("autoWordDelay"))||900),g=Math.max(200,Number(i("refreshDelay"))||700),d=i("allow"),m=Array.isArray(d)?d.filter(e=>typeof e=="string"):[],w=i("lang"),T=typeof w=="string"?w:void 0,k=i("mapOnly")===!0,$=i("quickModel"),P=i("smartModel"),I=typeof $=="string"?$:void 0,F=typeof P=="string"?P:void 0,Z=i("fallbackModels"),D=Array.isArray(Z)?Z.filter(e=>typeof e=="string"):[],ae=i("localModels"),ee=Array.isArray(ae)?ae.filter(e=>typeof e=="string"):[],Ce=Math.max(1e4,Number(i("preferredTTL"))||3e5),M=kt(i("effortLevels")),te=i("effort"),Se=(()=>{if(typeof te=="string"){const t=M.findIndex(o=>o.name===te);if(t>=0)return t}const e=Number(te);return Number.isInteger(e)&&e>=0&&e<M.length?e:Math.min(1,M.length-1)})(),[s,O]=f.createSignal($t),[ne,Te]=f.createSignal(Se),[re,le]=f.createSignal(),U={},ie={};let E,oe=0,Y=0,R,B,W;const q=()=>r.screen.current()?.composer,Q=()=>M[ne()]??M[0];function J(e,t=!1,o=1800){le({text:e,settings:t}),B&&clearTimeout(B),B=setTimeout(()=>le(void 0),o)}function ce(e,t){R&&clearTimeout(R),R=setTimeout(()=>{R=void 0,e()},t)}function L(){Y++,O(e=>({...e,open:!1,loading:!1,error:void 0,suggestions:[]}))}function G(){const e=q()?.model();return e?{providerID:e.providerID,modelID:e.modelID,variant:e.variant}:void 0}function _e(e){const t=Number(i("count"));return Number.isFinite(t)&&t>0?Math.min(6,Math.trunc(t)):typeof Q().count=="number"?Q().count:e==="paragraph"?2:3}function De(e){const t=Q(),o=t.model??(e==="prompt"?"smart":"quick"),c=o==="quick"?N(I)??G():o==="smart"?N(F)??G():N(o)??G();if(c)return t.variant?{...c,variant:t.variant}:c}function Me(e){const t=U[e];if(t){if(Date.now()-t.at>Ce){delete U[e];return}return t.model}}function Ae(e){const t=De(e),o=N(I),c=N(F);return at([Me(e),...ee.map(p=>N(p)),t,c,o,...D.map(p=>N(p)),G()])}function de(e){return Math.min(6e4,2e3*2**Math.max(0,e-1))}function Ie(){return E!==void 0&&Date.now()<E.until}function Ee(e,t){const o=(E?.attempt??0)+1,c=Date.now()+de(o),p=E===void 0;if(E={message:e,attempt:o,until:c},p){const x=Math.round(de(o)/1e3);J(`Completions unavailable: ${Le(e)} Retrying in ${x}s.`,!0,5e3)}t?L():O(x=>({...x,loading:!1,error:e}))}function qe(){E&&(E=void 0,J("Completion model recovered."))}function Le(e){const t=e.replace(/\s+/g," ").trim();return t.length>140?`${t.slice(0,137)}…`:t}function je(e){return Math.round(ie[e]??1500)}function ze(e,t){const o=ie[e];ie[e]=o?o*.7+t*.3:t}async function j(e,t={}){const o=q();if(!o)return;const c=o.text();if(!c.trim())return;const p=t.auto===!0;if(p&&Ie())return;const x=p?1:_e(e),v=Ae(e),C=++Y,u=Date.now();O({open:!0,mode:e,auto:p,loading:!0,suggestions:[],index:0,base:c,startedAt:u,eta:je(e),duration:void 0});try{const h={mode:e,text:c,count:x,models:v,model:v[0]},y=await r.client.rpc(ke).complete(h);if(C!==Y)return;const A=Date.now()-u;ze(e,A),y?.model&&(U[e]={model:y.model,at:Date.now()}),qe();const S=Array.isArray(y?.suggestions)?y.suggestions.filter(z=>typeof z=="string"&&z.trim().length>0):[];O(z=>({...z,loading:!1,suggestions:S,index:0,open:S.length>0,model:y?.model??z.model,duration:A,eta:void 0}))}catch(h){if(C!==Y)return;Ee(h instanceof Error?h.message:String(h),p)}}function ue(e=f.untrack(s).index){const o=f.untrack(s).suggestions[e];if(!o)return;const c=q();c&&(W=o,c.setText(o),c.focus(),L())}function Ne(e){O(t=>({...t,index:e}))}function X(e){O(t=>t.suggestions.length>0?{...t,index:(t.index+e+t.suggestions.length)%t.suggestions.length}:t)}function pe(){const e=f.untrack(s);!e.open&&!e.error||j(e.mode,{auto:e.auto})}function se(e){const t=Math.max(0,Math.min(M.length-1,ne()+e));if(t===ne()){J(`Effort: ${Q().name} (${e>0?"maximum":"minimum"})`);return}Te(t);for(const p of Object.keys(U))delete U[p];const o=M[t];J(`Effort: ${o.name}${o.count?` · ${o.count} suggestions`:""}`);const c=f.untrack(s);c.open&&j(c.mode,{auto:c.auto})}function Pe(){if(typeof document>"u")return!0;const e=document.activeElement;if(!e)return!0;if(e instanceof HTMLTextAreaElement||e instanceof HTMLInputElement)return e.selectionStart===e.value.length&&e.selectionEnd===e.value.length;const t=window.getSelection();if(!t||t.rangeCount===0)return!0;if(!t.isCollapsed)return!1;const o=t.getRangeAt(0);if(!e.contains(o.endContainer))return!0;const c=document.createRange();return c.selectNodeContents(e),o.compareBoundaryPoints(Range.END_TO_END,c)===0}const Fe=new Set([",",".",";",":","!","?"]);function Oe(){if(typeof document>"u")return;const e=document.activeElement;if(e instanceof HTMLTextAreaElement||e instanceof HTMLInputElement||e instanceof HTMLElement&&e.isContentEditable)return e}function Re(e){return e instanceof HTMLTextAreaElement||e instanceof HTMLInputElement?e.value:e.innerText??e.textContent??void 0}function me(e){if(e.focused())return!0;const t=Oe();if(!t)return!1;const o=Re(t);return o!==void 0&&o.trimEnd()===e.text().trimEnd()}function We(){const e=q();if(!e||!me(e))return;const t=e.text();if(!(!t||/\s$/.test(t))&&/[A-Za-z'’-]$/.test(t)&&Pe())return{target:e,text:t}}async function He(e){try{const t=await r.client.rpc(ke).correct({text:e,lang:T});return typeof t?.text=="string"?t.text:void 0}catch{return}}function Ke(e,t){const o=We();if(!o)return;const{target:c,text:p}=o,x=it(p,{allow:m,lang:T,mapOnly:k});if(x!==p){t?.preventDefault(),t?.stopPropagation(),W=x+e,c.setText(x+e),L();return}const v=p.search(/[A-Za-z'’-]+$/),C=v>=0?p.slice(v):"";He(p).then(u=>{if(!u||u===p||v<0||!C)return;const h=/[A-Za-z'’-]+$/.exec(u)?.[0];if(!h||h===C)return;const y=q();if(!y)return;const A=y.text();if(!A.startsWith(p.slice(0,v)+C))return;const S=A.slice(0,v)+h+A.slice(v+C.length);W=S,y.setText(S)})}function fe(e){if(e.defaultPrevented||e.isComposing)return;const t=e.key;if(e.altKey&&!e.ctrlKey&&!e.metaKey&&(t==="."||t===",")){const o=q();if(!o||!me(o))return;e.preventDefault(),e.stopPropagation(),oe=Date.now(),se(t==="."?1:-1);return}e.ctrlKey||e.metaKey||e.altKey||t!==" "&&!Fe.has(t)||Ke(t,e)}typeof document<"u"&&document.addEventListener("keydown",fe,!0);const _=e=>r.add(V.Command,e);_(()=>({id:"complete-word",title:"Complete word",section:"prompt",bind:"ctrl+space",editable:!0,run:()=>{j("word")}})),_(()=>({id:"complete-paragraph",title:"Complete paragraph",section:"prompt",bind:"ctrl+shift+space",editable:!0,run:()=>{j("paragraph")}})),_(()=>({id:"complete-prompt",title:"Complete prompt",section:"prompt",bind:"ctrl+alt+space",editable:!0,run:()=>{j("prompt")}})),_(()=>({id:"next-suggestion",title:"Next completion",section:"prompt",bind:"tab",editable:!0,hidden:!0,enabled:s().open&&s().suggestions.length>0,run:()=>X(1)})),_(()=>({id:"previous-suggestion",title:"Previous completion",section:"prompt",bind:"shift+tab",editable:!0,hidden:!0,enabled:s().open&&s().suggestions.length>0,run:()=>X(-1)})),_(()=>({id:"accept-suggestion",title:"Accept completion",section:"prompt",bind:"enter",editable:!0,hidden:!0,enabled:s().open&&s().suggestions.length>0,run:()=>ue()})),_(()=>({id:"dismiss-suggestion",title:"Dismiss completion",section:"prompt",bind:"escape",editable:!0,hidden:!0,enabled:s().open,run:()=>L()})),_(()=>({id:"regenerate-suggestion",title:"Regenerate completion",section:"prompt",bind:"ctrl+.",editable:!0,hidden:!0,enabled:s().open||s().error!==void 0,run:()=>pe()})),_(()=>({id:"increase-effort",title:"Increase completion effort",section:"prompt",bind:"alt+.",editable:!0,run:()=>{Date.now()-oe<250||se(1)}})),_(()=>({id:"decrease-effort",title:"Decrease completion effort",section:"prompt",bind:"alt+,",editable:!0,run:()=>{Date.now()-oe<250||se(-1)}}));function Ze(){return f.createEffect(f.on(()=>r.screen.current()?.composer.text()??"",e=>{if(W!==void 0&&e===W){W=void 0;return}const t=f.untrack(s);if(!e){t.open&&L();return}const o=q();if(o){if(/[\s`]$/.test(e)){t.open&&t.auto&&L();return}if(t.open){if(t.error!==void 0)return;ce(()=>{const c=f.untrack(s);c.open&&c.base!==e&&j(c.mode,{auto:c.auto})},g);return}a&&o.focused()&&(e.length<2||!/[A-Za-z'’-]$/.test(e)||ce(()=>{f.untrack(s).open||j("word",{auto:!0})},l))}},{defer:!0})),f.onCleanup(()=>{R&&clearTimeout(R),B&&clearTimeout(B)}),[n.createComponent(f.Show,{get when(){return re()},get children(){var e=ct(),t=e.firstChild;return n.insert(t,()=>re().text),n.insert(e,n.createComponent(f.Show,{get when(){return re().settings},get children(){var o=lt();return o.$$click=()=>r.layout.settings("writeassist"),o}}),null),e}}),n.createComponent(Ue,{})]}function Ue(){const e=()=>s().suggestions[s().index],t=()=>s().mode==="word"?"Word":s().mode==="paragraph"?"Paragraph":"Prompt",o=()=>{const u=s().model;return u?`${u.providerID}/${u.modelID}`:""},c=u=>s().mode!=="word"?u:ot(s().base,u)||u,[p,x]=f.createSignal(0);f.createEffect(()=>{if(!s().loading)return;const u=setInterval(()=>x(h=>h+1),250);f.onCleanup(()=>clearInterval(u))});const v=()=>{p();const u=s().startedAt;return u?Math.max(0,Date.now()-u):0},C=()=>{const u=s();if(u.loading)return`${(v()/1e3).toFixed(1)}s / ~${((u.eta??0)/1e3).toFixed(1)}s`;if(u.error!==void 0||u.duration===void 0)return"";const h=u.suggestions.length;return`${h} suggestion${h===1?"":"s"} in ${(u.duration/1e3).toFixed(1)}s`};return n.createComponent(f.Show,{get when(){return s().open||s().error!==void 0},get children(){var u=bt(),h=u.firstChild,y=h.firstChild,A=y.firstChild,S=y.nextSibling,z=S.nextSibling,ge=z.nextSibling,he=ge.nextSibling,be=he.nextSibling,Qe=be.nextSibling,we=h.nextSibling;return n.insert(y,t,A),n.insert(y,()=>Q().name,null),n.insert(y,()=>s().auto?" · auto":"",null),n.insert(h,n.createComponent(f.Show,{get when(){return s().loading},get children(){return dt()}}),S),n.insert(h,n.createComponent(f.Show,{get when(){return C()},get children(){var b=ut();return n.insert(b,C),b}}),S),n.insert(h,n.createComponent(f.Show,{get when(){return s().error!==void 0},get children(){var b=pt();return n.insert(b,()=>s().error),n.effect(()=>n.setAttribute(b,"title",s().error)),b}}),S),n.insert(h,n.createComponent(f.Show,{get when(){return n.memo(()=>!s().loading&&s().error===void 0)()&&s().suggestions.length>0},get children(){var b=mt(),H=b.firstChild;return n.insert(b,()=>s().index+1,H),n.insert(b,()=>s().suggestions.length,null),b}}),S),n.insert(h,n.createComponent(f.Show,{get when(){return s().model!==void 0},get children(){var b=ft();return b.firstChild,n.insert(b,o,null),n.effect(()=>n.setAttribute(b,"title",o())),b}}),S),ge.$$click=()=>X(-1),he.$$click=()=>X(1),be.$$click=()=>pe(),Qe.$$click=()=>L(),n.insert(u,n.createComponent(f.Show,{get when(){return n.memo(()=>s().error!==void 0)()&&s().suggestions.length===0},get children(){return gt()}}),we),n.insert(we,n.createComponent(f.For,{get each(){return s().suggestions},children:(b,H)=>(()=>{var K=wt(),ve=K.firstChild,Ve=ve.nextSibling;return K.addEventListener("mouseenter",()=>Ne(H())),K.$$click=()=>ue(H()),n.setAttribute(K,"title",b),n.insert(ve,()=>H()+1),n.insert(Ve,()=>c(b)),n.effect(()=>K.classList.toggle("writeassist-card-active",H()===s().index)),K})()})),n.insert(u,n.createComponent(f.Show,{get when(){return e()},get children(){var b=ht();return n.insert(b,e),b}}),null),u}})}function Be(){const e=r.ui;return n.createComponent(e.SettingsLayout,{title:"WriteAssist",description:"Autocorrect and model-backed completions for prompts.",get children(){return[n.createComponent(e.SettingsSection,{title:"Models",get children(){return[n.createComponent(e.SettingsRow,{id:"models",title:"Completion models",description:"Set quickModel, smartModel, localModels and fallbackModels in opencode.json.",get children(){var t=vt(),o=t.firstChild;o.firstChild;var c=o.nextSibling;c.firstChild;var p=c.nextSibling;p.firstChild;var x=p.nextSibling;return x.firstChild,n.insert(o,I??"composer model",null),n.insert(c,F??"composer model",null),n.insert(p,(()=>{var v=n.memo(()=>ee.length>0);return()=>v()?ee.join(", "):"none"})(),null),n.insert(x,(()=>{var v=n.memo(()=>D.length>0);return()=>v()?D.join(", "):"none"})(),null),t}}),n.createComponent(e.SettingsRow,{id:"download",title:"Download a small local model",description:"Completions do not need much juice, so a tiny model is enough.",get children(){var t=xt(),o=t.firstChild,c=o.nextSibling,p=c.nextSibling,x=p.nextSibling,v=x.firstChild,C=v.nextSibling;return v.$$click=()=>r.system.openExternal("https://ollama.com/library/qwen2.5"),C.$$click=()=>r.system.openExternal("https://opencode.ai/docs/models"),t}})]}}),n.createComponent(e.SettingsSection,{title:"Effort",get children(){return n.createComponent(e.SettingsRow,{id:"effort",title:"Effort levels",description:"Alt+. and Alt+, cycle these levels; each level can pick a model, variant and suggestion count.",get children(){var t=yt(),o=t.firstChild;return n.insert(o,()=>M.map(c=>c.name).join(" → ")),t}})}})]}})}return r.add(V.SettingsPage,{id:"writeassist",icon:"settings-gear",get title(){return"WriteAssist"},entries:[{id:"models",title:"Completion models",keywords:"quick smart local fallback"},{id:"download",title:"Download a small local model",keywords:"ollama free tiny"},{id:"effort",title:"Effort levels",keywords:"effort hotkey"}],render:()=>n.createComponent(Be,{})}),r.add(V.Style,Ct),r.add(V.Slot,{at:"window.bottom",render:()=>n.createComponent(Ze,{})}),()=>{typeof document<"u"&&document.removeEventListener("keydown",fe,!0)}}});n.delegateEvents(["click"]);exports.default=St;
