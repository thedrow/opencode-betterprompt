"use strict";Object.defineProperties(exports,{__esModule:{value:!0},[Symbol.toStringTag]:{value:"Module"}});const n=require("solid-js/web"),Q=require("@opencode/plugin/gui"),m=require("solid-js"),Ye=require("@opencode/plugin/rpc"),Je={teh:"the",hte:"the",thier:"their",recieve:"receive",recieved:"received",recieving:"receiving",seperate:"separate",definately:"definitely",occured:"occurred",wierd:"weird",adn:"and",waht:"what",jsut:"just",alot:"a lot",untill:"until",becuase:"because",beacuse:"because",freind:"friend",tommorow:"tomorrow",togehter:"together",neccessary:"necessary",accross:"across",agressive:"aggressive",apparant:"apparent",begining:"beginning",calender:"calendar",comitted:"committed",concensus:"consensus",dependancy:"dependency",existense:"existence",foriegn:"foreign",gaurd:"guard",happend:"happened",immediatly:"immediately",independant:"independent",knowlege:"knowledge",liesure:"leisure",maintenence:"maintenance",occassion:"occasion",persistant:"persistent",priviledge:"privilege",questionaire:"questionnaire",recomend:"recommend",refered:"referred",relevent:"relevant",responsability:"responsibility",succesful:"successful",sucess:"success",threshhold:"threshold",wich:"which",micheal:"michael",autocorect:"autocorrect",dont:"don't",doesnt:"doesn't",isnt:"isn't",wasnt:"wasn't",wouldnt:"wouldn't",couldnt:"couldn't",shouldnt:"shouldn't",youre:"you're",theyre:"they're",thats:"that's"},xe=new Set(`opencode subq savant omer npm npx bun deno nodejs typescript javascript tsx jsx json jsonc yaml toml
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
  anthropic openai gemini claude gpt llama mistral subquadratic`.split(/\s+/).filter(Boolean)),Ge=/[A-Za-z][A-Za-z'’-]*/g;function Xe(r){const i=[],a=l=>{for(const f of r.matchAll(l)){const d=f.index??0;i.push([d,d+f[0].length])}};return a(/`[^`]*`/g),a(/(?:https?|ftp):\/\/\S+/g),a(/(?:^|\s)[~./][^\s]*/g),a(/\S*[/\\]\S*/g),a(/\S*[0-9_]\S*/g),a(/@\S+/g),a(/\b\w+\.\w+\b/g),i}function et(r,i,a){return a.some(([l,f])=>r<f&&i>l)}function ye(r,i){return r.length>1&&r===r.toUpperCase()?i.toUpperCase():r[0]===r[0]?.toUpperCase()?i[0]?.toUpperCase()+i.slice(1):i}function tt(r,i){const a=r.length+1,l=i.length+1,f=Array.from({length:a},(d,p)=>{const b=new Array(l).fill(0);return b[0]=p,b});for(let d=0;d<l;d++)f[0][d]=d;for(let d=1;d<a;d++)for(let p=1;p<l;p++){const b=r[d-1]===i[p-1]?0:1;f[d][p]=Math.min(f[d-1][p]+1,f[d][p-1]+1,f[d-1][p-1]+b),d>1&&p>1&&r[d-1]===i[p-2]&&r[d-2]===i[p-1]&&(f[d][p]=Math.min(f[d][p],f[d-2][p-2]+1))}return f[a-1][l-1]}function nt(r,i){const a=r.toLowerCase();let l,f=Number.POSITIVE_INFINITY;for(const p of i){if(!/^[A-Za-z']+$/.test(p))continue;const b=tt(a,p.toLowerCase());b<f&&(l=p,f=b)}if(!l)return;const d=a.length>=7&&l.toLowerCase().slice(0,3)===a.slice(0,3)?2:1;return f<=d?l:void 0}function rt(r,i){const a=Xe(r),l=i.allow?new Set([...xe,...[...i.allow].map(C=>C.toLowerCase())]):xe,d=!i.mapOnly&&i.suggest&&/^[\x00-\x7F]*$/.test(r)?i.suggest(r):new Map,p=[];for(const C of r.matchAll(Ge)){const y=C[0],k=C.index??0,N=k+y.length;if(et(k,N,a))continue;const I=y.toLowerCase().replace(/’/g,"'"),P=Je[I];if(P){p.push({start:k,end:N,text:ye(y,P)});continue}if(l.has(I))continue;const K=/[A-Z]/.test(y);if(K&&!(k===0||/[.!?:;]\s*$/.test(r.slice(0,k)))||y.length<3)continue;const D=nt(y,d.get(k)??[]);D&&D.toLowerCase()!==I&&(K&&D[0].toLowerCase()!==y[0].toLowerCase()||p.push({start:k,end:N,text:ye(y,D)}))}let b=r;for(const C of p.sort((y,k)=>k.start-y.start))b=b.slice(0,C.start)+C.text+b.slice(C.end);return b}function it(r,i={}){if(!r||r.length>2e4)return r;let a=!1;return r.split(`
`).map(l=>/^\s*(?:```|~~~)/.test(l)?(a=!a,l):a?l:rt(l,i)).join(`
`)}function ot(r,i){let a=0;const l=Math.min(r.length,i.length);for(;a<l&&r[a]===i[a];)a++;return i.slice(a).trimStart()}function z(r){if(!r)return;const i=r.indexOf("/");if(!(i<=0||i===r.length-1))return{providerID:r.slice(0,i),modelID:r.slice(i+1)}}function st(r){return`${r.providerID}/${r.modelID}${r.variant?`#${r.variant}`:""}`}function at(r){const i=new Set,a=[];for(const l of r){if(!l?.providerID||!l.modelID)continue;const f=st(l);i.has(f)||(i.add(f),a.push(l))}return a}const ke=Ye.Rpc.define({id:"writeassist.complete",methods:{complete:{input:{type:"object",properties:{mode:{type:"string",enum:["word","paragraph","prompt"]},text:{type:"string"},count:{type:"integer",minimum:1,maximum:6},hint:{type:"string"},models:{type:"array",items:{type:"object",properties:{providerID:{type:"string"},modelID:{type:"string"},variant:{type:"string"}},required:["providerID","modelID"]}},model:{type:"object",properties:{providerID:{type:"string"},modelID:{type:"string"},variant:{type:"string"}},required:["providerID","modelID"]}},required:["mode","text"]},output:{type:"object",properties:{suggestions:{type:"array",items:{type:"string"}},model:{type:"object",properties:{providerID:{type:"string"},modelID:{type:"string"},variant:{type:"string"}},required:["providerID","modelID"]}},required:["suggestions"]}},correct:{input:{type:"object",properties:{text:{type:"string"},lang:{type:"string"}},required:["text"]},output:{type:"object",properties:{text:{type:"string"}},required:["text"]}}},events:{}});var lt=n.template("<button class=writeassist-button>Model settings"),ct=n.template("<div class=writeassist-notice><span>"),dt=n.template("<span class=writeassist-spinner>"),ut=n.template("<span class=writeassist-muted>"),pt=n.template("<span class=writeassist-error>"),mt=n.template("<span class=writeassist-muted>/"),ft=n.template('<span class="writeassist-muted writeassist-model">via '),gt=n.template("<div class=writeassist-muted>Check `quickModel` / `smartModel` in the plugin options, or press Ctrl+. to retry."),ht=n.template("<div class=writeassist-preview>"),bt=n.template('<div class=writeassist-panel><div class=writeassist-head><span class=writeassist-badge> · </span><span class=writeassist-grow></span><span class="writeassist-keys writeassist-muted"><span><kbd>Tab</kbd><kbd>Shift+Tab</kbd> next</span><span><kbd>Enter</kbd> accept</span><span><kbd>Ctrl+.</kbd> retry</span><span><kbd>Alt+.</kbd><kbd>Alt+,</kbd> effort</span><span><kbd>Esc</kbd> close</span></span><button class=writeassist-button title="Previous suggestion (Shift+Tab)">‹</button><button class=writeassist-button title="Next suggestion (Tab)">›</button><button class=writeassist-button title="Regenerate (Ctrl+.)">↻</button><button class=writeassist-button title="Close (Esc)">×</button></div><div class=writeassist-cards>'),wt=n.template("<button class=writeassist-card><span class=writeassist-index></span><span class=writeassist-text>"),vt=n.template("<div class=writeassist-settings-list><div>Quick: </div><div>Smart: </div><div>Local: </div><div>Fallbacks: "),xt=n.template('<div class=writeassist-settings-list><div>Install Ollama, then pull a tiny model:</div><code>ollama pull qwen2.5:0.5b</code><div>Then set <code>localModels</code> to <code>["ollama/qwen2.5:0.5b"]</code>.</div><div class=writeassist-settings-actions><button class=writeassist-button>Browse models</button><button class=writeassist-button>OpenCode models'),yt=n.template("<div class=writeassist-settings-list><div>");const $e=[{name:"low",model:"quick",count:1},{name:"medium",model:"quick",count:3},{name:"high",model:"smart",count:5}];function kt(r){if(!Array.isArray(r)||r.length===0)return $e;const i=[];for(const a of r){if(typeof a=="string"&&a.trim()){i.push({name:a.trim()});continue}if(!a||typeof a!="object")continue;const l=a,f=typeof l.name=="string"&&l.name.trim()?l.name.trim():`level ${i.length+1}`,d=typeof l.model=="string"&&l.model?l.model:void 0,p=typeof l.variant=="string"&&l.variant?l.variant:void 0,b=Number(l.count);i.push({name:f,model:d,variant:p,count:Number.isFinite(b)&&b>0?Math.min(6,Math.trunc(b)):void 0})}return i.length>0?i:$e}const $t={open:!1,mode:"word",auto:!1,loading:!1,suggestions:[],index:0,base:""},Ct=`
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
`,St=Q.Plugin.define({setup(r){const i=e=>r.options?.[e],a=i("autoWord")!==!1,l=Math.max(250,Number(i("autoWordDelay"))||900),f=Math.max(200,Number(i("refreshDelay"))||700),d=i("allow"),p=Array.isArray(d)?d.filter(e=>typeof e=="string"):[],b=i("lang"),C=typeof b=="string"?b:void 0,y=i("mapOnly")===!0,k=i("quickModel"),N=i("smartModel"),I=typeof k=="string"?k:void 0,P=typeof N=="string"?N:void 0,K=i("fallbackModels"),D=Array.isArray(K)?K.filter(e=>typeof e=="string"):[],ae=i("localModels"),ee=Array.isArray(ae)?ae.filter(e=>typeof e=="string"):[],Ce=Math.max(1e4,Number(i("preferredTTL"))||3e5),M=kt(i("effortLevels")),te=i("effort"),Se=(()=>{if(typeof te=="string"){const t=M.findIndex(o=>o.name===te);if(t>=0)return t}const e=Number(te);return Number.isInteger(e)&&e>=0&&e<M.length?e:Math.min(1,M.length-1)})(),[s,F]=m.createSignal($t),[ne,Te]=m.createSignal(Se),[re,le]=m.createSignal(),U={},ie={};let A,oe=0,V=0,O,Z,R;const E=()=>r.screen.current()?.composer,B=()=>M[ne()]??M[0];function Y(e,t=!1,o=1800){le({text:e,settings:t}),Z&&clearTimeout(Z),Z=setTimeout(()=>le(void 0),o)}function ce(e,t){O&&clearTimeout(O),O=setTimeout(()=>{O=void 0,e()},t)}function q(){V++,F(e=>({...e,open:!1,loading:!1,error:void 0,suggestions:[]}))}function J(){const e=E()?.model();return e?{providerID:e.providerID,modelID:e.modelID,variant:e.variant}:void 0}function _e(e){const t=Number(i("count"));return Number.isFinite(t)&&t>0?Math.min(6,Math.trunc(t)):typeof B().count=="number"?B().count:e==="paragraph"?2:3}function De(e){const t=B(),o=t.model??(e==="prompt"?"smart":"quick"),c=o==="quick"?z(I)??J():o==="smart"?z(P)??J():z(o)??J();if(c)return t.variant?{...c,variant:t.variant}:c}function Me(e){const t=U[e];if(t){if(Date.now()-t.at>Ce){delete U[e];return}return t.model}}function Ie(e){const t=De(e),o=z(I),c=z(P);return at([Me(e),...ee.map(g=>z(g)),t,c,o,...D.map(g=>z(g)),J()])}function de(e){return Math.min(6e4,2e3*2**Math.max(0,e-1))}function Ae(){return A!==void 0&&Date.now()<A.until}function Ee(e,t){const o=(A?.attempt??0)+1,c=Date.now()+de(o),g=A===void 0;if(A={message:e,attempt:o,until:c},g){const v=Math.round(de(o)/1e3);Y(`Completions unavailable: ${Le(e)} Retrying in ${v}s.`,!0,5e3)}t?q():F(v=>({...v,loading:!1,error:e}))}function qe(){A&&(A=void 0,Y("Completion model recovered."))}function Le(e){const t=e.replace(/\s+/g," ").trim();return t.length>140?`${t.slice(0,137)}…`:t}function je(e){return Math.round(ie[e]??1500)}function ze(e,t){const o=ie[e];ie[e]=o?o*.7+t*.3:t}async function L(e,t={}){const o=E();if(!o)return;const c=o.text();if(!c.trim())return;const g=t.auto===!0;if(g&&Ae())return;const v=g?1:_e(e),x=Ie(e),$=++V,u=Date.now();F({open:!0,mode:e,auto:g,loading:!0,suggestions:[],index:0,base:c,startedAt:u,eta:je(e),duration:void 0});try{const w={mode:e,text:c,count:v,models:x,model:x[0]},S=await r.client.rpc(ke).complete(w);if($!==V)return;const X=Date.now()-u;ze(e,X),S?.model&&(U[e]={model:S.model,at:Date.now()}),qe();const _=Array.isArray(S?.suggestions)?S.suggestions.filter(j=>typeof j=="string"&&j.trim().length>0):[];F(j=>({...j,loading:!1,suggestions:_,index:0,open:_.length>0,model:S?.model??j.model,duration:X,eta:void 0}))}catch(w){if($!==V)return;Ee(w instanceof Error?w.message:String(w),g)}}function ue(e=m.untrack(s).index){const o=m.untrack(s).suggestions[e];if(!o)return;const c=E();c&&(R=o,c.setText(o),c.focus(),q())}function Ne(e){F(t=>({...t,index:e}))}function G(e){F(t=>t.suggestions.length>0?{...t,index:(t.index+e+t.suggestions.length)%t.suggestions.length}:t)}function pe(){const e=m.untrack(s);!e.open&&!e.error||L(e.mode,{auto:e.auto})}function se(e){const t=Math.max(0,Math.min(M.length-1,ne()+e));if(t===ne()){Y(`Effort: ${B().name} (${e>0?"maximum":"minimum"})`);return}Te(t);for(const g of Object.keys(U))delete U[g];const o=M[t];Y(`Effort: ${o.name}${o.count?` · ${o.count} suggestions`:""}`);const c=m.untrack(s);c.open&&L(c.mode,{auto:c.auto})}function Pe(){if(typeof document>"u")return!0;const e=document.activeElement;if(!e)return!0;if(e instanceof HTMLTextAreaElement||e instanceof HTMLInputElement)return e.selectionStart===e.value.length&&e.selectionEnd===e.value.length;const t=window.getSelection();if(!t||t.rangeCount===0)return!0;if(!t.isCollapsed)return!1;const o=t.getRangeAt(0);if(!e.contains(o.endContainer))return!0;const c=document.createRange();return c.selectNodeContents(e),o.compareBoundaryPoints(Range.END_TO_END,c)===0}const Fe=new Set([",",".",";",":","!","?"]);function Oe(){if(typeof document>"u")return;const e=document.activeElement;if(e instanceof HTMLTextAreaElement||e instanceof HTMLInputElement||e instanceof HTMLElement&&e.isContentEditable)return e}function Re(e){return e instanceof HTMLTextAreaElement||e instanceof HTMLInputElement?e.value:e.innerText??e.textContent??void 0}function me(e){if(e.focused())return!0;const t=Oe();if(!t)return!1;const o=Re(t);return o!==void 0&&o.trimEnd()===e.text().trimEnd()}function We(){const e=E();if(!e||!me(e))return;const t=e.text();if(!(!t||/\s$/.test(t))&&/[A-Za-z'’-]$/.test(t)&&Pe())return{target:e,text:t}}async function He(e){try{const t=await r.client.rpc(ke).correct({text:e,lang:C});return typeof t?.text=="string"?t.text:void 0}catch{return}}function Ke(e,t){const o=We();if(!o)return;const{target:c,text:g}=o,v=it(g,{allow:p,lang:C,mapOnly:y});if(v!==g){t?.preventDefault(),t?.stopPropagation(),R=v+e,c.setText(v+e),q();return}const x=g+e;He(g).then($=>{if(!$||$===g)return;const u=E();!u||u.text()!==x||(R=$+e,u.setText($+e))})}function fe(e){if(e.defaultPrevented||e.isComposing)return;const t=e.key;if(e.altKey&&!e.ctrlKey&&!e.metaKey&&(t==="."||t===",")){const o=E();if(!o||!me(o))return;e.preventDefault(),e.stopPropagation(),oe=Date.now(),se(t==="."?1:-1);return}e.ctrlKey||e.metaKey||e.altKey||t!==" "&&!Fe.has(t)||Ke(t,e)}typeof document<"u"&&document.addEventListener("keydown",fe,!0);const T=e=>r.add(Q.Command,e);T(()=>({id:"complete-word",title:"Complete word",section:"prompt",bind:"ctrl+space",editable:!0,run:()=>{L("word")}})),T(()=>({id:"complete-paragraph",title:"Complete paragraph",section:"prompt",bind:"ctrl+shift+space",editable:!0,run:()=>{L("paragraph")}})),T(()=>({id:"complete-prompt",title:"Complete prompt",section:"prompt",bind:"ctrl+alt+space",editable:!0,run:()=>{L("prompt")}})),T(()=>({id:"next-suggestion",title:"Next completion",section:"prompt",bind:"tab",editable:!0,hidden:!0,enabled:s().open&&s().suggestions.length>0,run:()=>G(1)})),T(()=>({id:"previous-suggestion",title:"Previous completion",section:"prompt",bind:"shift+tab",editable:!0,hidden:!0,enabled:s().open&&s().suggestions.length>0,run:()=>G(-1)})),T(()=>({id:"accept-suggestion",title:"Accept completion",section:"prompt",bind:"enter",editable:!0,hidden:!0,enabled:s().open&&s().suggestions.length>0,run:()=>ue()})),T(()=>({id:"dismiss-suggestion",title:"Dismiss completion",section:"prompt",bind:"escape",editable:!0,hidden:!0,enabled:s().open,run:()=>q()})),T(()=>({id:"regenerate-suggestion",title:"Regenerate completion",section:"prompt",bind:"ctrl+.",editable:!0,hidden:!0,enabled:s().open||s().error!==void 0,run:()=>pe()})),T(()=>({id:"increase-effort",title:"Increase completion effort",section:"prompt",bind:"alt+.",editable:!0,run:()=>{Date.now()-oe<250||se(1)}})),T(()=>({id:"decrease-effort",title:"Decrease completion effort",section:"prompt",bind:"alt+,",editable:!0,run:()=>{Date.now()-oe<250||se(-1)}}));function Ue(){return m.createEffect(m.on(()=>r.screen.current()?.composer.text()??"",e=>{if(R!==void 0&&e===R){R=void 0;return}const t=m.untrack(s);if(!e){t.open&&q();return}const o=E();if(o){if(/[\s`]$/.test(e)){t.open&&t.auto&&q();return}if(t.open){if(t.error!==void 0)return;ce(()=>{const c=m.untrack(s);c.open&&c.base!==e&&L(c.mode,{auto:c.auto})},f);return}a&&o.focused()&&(e.length<2||!/[A-Za-z'’-]$/.test(e)||ce(()=>{m.untrack(s).open||L("word",{auto:!0})},l))}},{defer:!0})),m.onCleanup(()=>{O&&clearTimeout(O),Z&&clearTimeout(Z)}),[n.createComponent(m.Show,{get when(){return re()},get children(){var e=ct(),t=e.firstChild;return n.insert(t,()=>re().text),n.insert(e,n.createComponent(m.Show,{get when(){return re().settings},get children(){var o=lt();return o.$$click=()=>r.layout.settings("writeassist"),o}}),null),e}}),n.createComponent(Ze,{})]}function Ze(){const e=()=>s().suggestions[s().index],t=()=>s().mode==="word"?"Word":s().mode==="paragraph"?"Paragraph":"Prompt",o=()=>{const u=s().model;return u?`${u.providerID}/${u.modelID}`:""},c=u=>s().mode!=="word"?u:ot(s().base,u)||u,[g,v]=m.createSignal(0);m.createEffect(()=>{if(!s().loading)return;const u=setInterval(()=>v(w=>w+1),250);m.onCleanup(()=>clearInterval(u))});const x=()=>{g();const u=s().startedAt;return u?Math.max(0,Date.now()-u):0},$=()=>{const u=s();if(u.loading)return`${(x()/1e3).toFixed(1)}s / ~${((u.eta??0)/1e3).toFixed(1)}s`;if(u.error!==void 0||u.duration===void 0)return"";const w=u.suggestions.length;return`${w} suggestion${w===1?"":"s"} in ${(u.duration/1e3).toFixed(1)}s`};return n.createComponent(m.Show,{get when(){return s().open||s().error!==void 0},get children(){var u=bt(),w=u.firstChild,S=w.firstChild,X=S.firstChild,_=S.nextSibling,j=_.nextSibling,ge=j.nextSibling,he=ge.nextSibling,be=he.nextSibling,Qe=be.nextSibling,we=w.nextSibling;return n.insert(S,t,X),n.insert(S,()=>B().name,null),n.insert(S,()=>s().auto?" · auto":"",null),n.insert(w,n.createComponent(m.Show,{get when(){return s().loading},get children(){return dt()}}),_),n.insert(w,n.createComponent(m.Show,{get when(){return $()},get children(){var h=ut();return n.insert(h,$),h}}),_),n.insert(w,n.createComponent(m.Show,{get when(){return s().error!==void 0},get children(){var h=pt();return n.insert(h,()=>s().error),n.effect(()=>n.setAttribute(h,"title",s().error)),h}}),_),n.insert(w,n.createComponent(m.Show,{get when(){return n.memo(()=>!s().loading&&s().error===void 0)()&&s().suggestions.length>0},get children(){var h=mt(),W=h.firstChild;return n.insert(h,()=>s().index+1,W),n.insert(h,()=>s().suggestions.length,null),h}}),_),n.insert(w,n.createComponent(m.Show,{get when(){return s().model!==void 0},get children(){var h=ft();return h.firstChild,n.insert(h,o,null),n.effect(()=>n.setAttribute(h,"title",o())),h}}),_),ge.$$click=()=>G(-1),he.$$click=()=>G(1),be.$$click=()=>pe(),Qe.$$click=()=>q(),n.insert(u,n.createComponent(m.Show,{get when(){return n.memo(()=>s().error!==void 0)()&&s().suggestions.length===0},get children(){return gt()}}),we),n.insert(we,n.createComponent(m.For,{get each(){return s().suggestions},children:(h,W)=>(()=>{var H=wt(),ve=H.firstChild,Ve=ve.nextSibling;return H.addEventListener("mouseenter",()=>Ne(W())),H.$$click=()=>ue(W()),n.setAttribute(H,"title",h),n.insert(ve,()=>W()+1),n.insert(Ve,()=>c(h)),n.effect(()=>H.classList.toggle("writeassist-card-active",W()===s().index)),H})()})),n.insert(u,n.createComponent(m.Show,{get when(){return e()},get children(){var h=ht();return n.insert(h,e),h}}),null),u}})}function Be(){const e=r.ui;return n.createComponent(e.SettingsLayout,{title:"WriteAssist",description:"Autocorrect and model-backed completions for prompts.",get children(){return[n.createComponent(e.SettingsSection,{title:"Models",get children(){return[n.createComponent(e.SettingsRow,{id:"models",title:"Completion models",description:"Set quickModel, smartModel, localModels and fallbackModels in opencode.json.",get children(){var t=vt(),o=t.firstChild;o.firstChild;var c=o.nextSibling;c.firstChild;var g=c.nextSibling;g.firstChild;var v=g.nextSibling;return v.firstChild,n.insert(o,I??"composer model",null),n.insert(c,P??"composer model",null),n.insert(g,(()=>{var x=n.memo(()=>ee.length>0);return()=>x()?ee.join(", "):"none"})(),null),n.insert(v,(()=>{var x=n.memo(()=>D.length>0);return()=>x()?D.join(", "):"none"})(),null),t}}),n.createComponent(e.SettingsRow,{id:"download",title:"Download a small local model",description:"Completions do not need much juice, so a tiny model is enough.",get children(){var t=xt(),o=t.firstChild,c=o.nextSibling,g=c.nextSibling,v=g.nextSibling,x=v.firstChild,$=x.nextSibling;return x.$$click=()=>r.system.openExternal("https://ollama.com/library/qwen2.5"),$.$$click=()=>r.system.openExternal("https://opencode.ai/docs/models"),t}})]}}),n.createComponent(e.SettingsSection,{title:"Effort",get children(){return n.createComponent(e.SettingsRow,{id:"effort",title:"Effort levels",description:"Alt+. and Alt+, cycle these levels; each level can pick a model, variant and suggestion count.",get children(){var t=yt(),o=t.firstChild;return n.insert(o,()=>M.map(c=>c.name).join(" → ")),t}})}})]}})}return r.add(Q.SettingsPage,{id:"writeassist",icon:"settings-gear",get title(){return"WriteAssist"},entries:[{id:"models",title:"Completion models",keywords:"quick smart local fallback"},{id:"download",title:"Download a small local model",keywords:"ollama free tiny"},{id:"effort",title:"Effort levels",keywords:"effort hotkey"}],render:()=>n.createComponent(Be,{})}),r.add(Q.Style,Ct),r.add(Q.Slot,{at:"window.bottom",render:()=>n.createComponent(Ue,{})}),()=>{typeof document<"u"&&document.removeEventListener("keydown",fe,!0)}}});n.delegateEvents(["click"]);exports.default=St;
