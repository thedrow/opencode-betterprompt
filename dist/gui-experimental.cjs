"use strict";Object.defineProperties(exports,{__esModule:{value:!0},[Symbol.toStringTag]:{value:"Module"}});const n=require("solid-js/web"),H=require("@opencode/plugin/gui"),g=require("solid-js"),Oe=require("@opencode/plugin/rpc"),Fe={teh:"the",hte:"the",thier:"their",recieve:"receive",recieved:"received",recieving:"receiving",seperate:"separate",definately:"definitely",occured:"occurred",wierd:"weird",adn:"and",waht:"what",jsut:"just",alot:"a lot",untill:"until",becuase:"because",beacuse:"because",freind:"friend",tommorow:"tomorrow",togehter:"together",neccessary:"necessary",accross:"across",agressive:"aggressive",apparant:"apparent",begining:"beginning",calender:"calendar",comitted:"committed",concensus:"consensus",dependancy:"dependency",existense:"existence",foriegn:"foreign",gaurd:"guard",happend:"happened",immediatly:"immediately",independant:"independent",knowlege:"knowledge",liesure:"leisure",maintenence:"maintenance",occassion:"occasion",persistant:"persistent",priviledge:"privilege",questionaire:"questionnaire",recomend:"recommend",refered:"referred",relevent:"relevant",responsability:"responsibility",succesful:"successful",sucess:"success",threshhold:"threshold",wich:"which",micheal:"michael",autocorect:"autocorrect",dont:"don't",doesnt:"doesn't",isnt:"isn't",wasnt:"wasn't",wouldnt:"wouldn't",couldnt:"couldn't",shouldnt:"shouldn't",youre:"you're",theyre:"they're",thats:"that's"},me=new Set(`opencode subq savant omer npm npx bun deno nodejs typescript javascript tsx jsx json jsonc yaml toml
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
  anthropic openai gemini claude gpt llama mistral subquadratic`.split(/\s+/).filter(Boolean)),Re=/[A-Za-z][A-Za-z'’-]*/g;function We(r){const i=[],s=a=>{for(const m of r.matchAll(a)){const u=m.index??0;i.push([u,u+m[0].length])}};return s(/`[^`]*`/g),s(/(?:https?|ftp):\/\/\S+/g),s(/(?:^|\s)[~./][^\s]*/g),s(/\S*[/\\]\S*/g),s(/\S*[0-9_]\S*/g),s(/@\S+/g),s(/\b\w+\.\w+\b/g),i}function Ue(r,i,s){return s.some(([a,m])=>r<m&&i>a)}function ge(r,i){return r.length>1&&r===r.toUpperCase()?i.toUpperCase():r[0]===r[0]?.toUpperCase()?i[0]?.toUpperCase()+i.slice(1):i}function Ze(r,i){const s=r.length+1,a=i.length+1,m=Array.from({length:s},(u,p)=>{const h=new Array(a).fill(0);return h[0]=p,h});for(let u=0;u<a;u++)m[0][u]=u;for(let u=1;u<s;u++)for(let p=1;p<a;p++){const h=r[u-1]===i[p-1]?0:1;m[u][p]=Math.min(m[u-1][p]+1,m[u][p-1]+1,m[u-1][p-1]+h),u>1&&p>1&&r[u-1]===i[p-2]&&r[u-2]===i[p-1]&&(m[u][p]=Math.min(m[u][p],m[u-2][p-2]+1))}return m[s-1][a-1]}function Ke(r,i){const s=r.toLowerCase();let a,m=Number.POSITIVE_INFINITY;for(const p of i){if(!/^[A-Za-z']+$/.test(p))continue;const h=Ze(s,p.toLowerCase());h<m&&(a=p,m=h)}if(!a)return;const u=s.length>=7&&a.toLowerCase().slice(0,3)===s.slice(0,3)?2:1;return m<=u?a:void 0}function Be(r,i){const s=We(r),a=i.allow?new Set([...me,...[...i.allow].map(k=>k.toLowerCase())]):me,u=!i.mapOnly&&i.suggest&&/^[\x00-\x7F]*$/.test(r)?i.suggest(r):new Map,p=[];for(const k of r.matchAll(Re)){const v=k[0],y=k.index??0,j=y+v.length;if(Ue(y,j,s))continue;const D=v.toLowerCase().replace(/’/g,"'"),L=Fe[D];if(L){p.push({start:y,end:j,text:ge(v,L)});continue}if(a.has(D))continue;const W=/[A-Z]/.test(v);if(W&&!(y===0||/[.!?:;]\s*$/.test(r.slice(0,y)))||v.length<3)continue;const S=Ke(v,u.get(y)??[]);S&&S.toLowerCase()!==D&&(W&&S[0].toLowerCase()!==v[0].toLowerCase()||p.push({start:y,end:j,text:ge(v,S)}))}let h=r;for(const k of p.sort((v,y)=>y.start-v.start))h=h.slice(0,k.start)+k.text+h.slice(k.end);return h}function He(r,i={}){if(!r||r.length>2e4)return r;let s=!1;return r.split(`
`).map(a=>/^\s*(?:```|~~~)/.test(a)?(s=!s,a):s?a:Be(a,i)).join(`
`)}function Qe(r,i){let s=0;const a=Math.min(r.length,i.length);for(;s<a&&r[s]===i[s];)s++;return i.slice(s).trimStart()}function E(r){if(!r)return;const i=r.indexOf("/");if(!(i<=0||i===r.length-1))return{providerID:r.slice(0,i),modelID:r.slice(i+1)}}function Ye(r){return`${r.providerID}/${r.modelID}${r.variant?`#${r.variant}`:""}`}function Je(r){const i=new Set,s=[];for(const a of r){if(!a?.providerID||!a.modelID)continue;const m=Ye(a);i.has(m)||(i.add(m),s.push(a))}return s}const fe=Oe.Rpc.define({id:"writeassist.complete",methods:{complete:{input:{type:"object",properties:{mode:{type:"string",enum:["word","paragraph","prompt"]},text:{type:"string"},count:{type:"integer",minimum:1,maximum:6},hint:{type:"string"},models:{type:"array",items:{type:"object",properties:{providerID:{type:"string"},modelID:{type:"string"},variant:{type:"string"}},required:["providerID","modelID"]}},model:{type:"object",properties:{providerID:{type:"string"},modelID:{type:"string"},variant:{type:"string"}},required:["providerID","modelID"]}},required:["mode","text"]},output:{type:"object",properties:{suggestions:{type:"array",items:{type:"string"}},model:{type:"object",properties:{providerID:{type:"string"},modelID:{type:"string"},variant:{type:"string"}},required:["providerID","modelID"]}},required:["suggestions"]}},correct:{input:{type:"object",properties:{text:{type:"string"},lang:{type:"string"}},required:["text"]},output:{type:"object",properties:{text:{type:"string"}},required:["text"]}}},events:{}});var Ve=n.template("<button class=writeassist-button>Model settings"),Ge=n.template("<div class=writeassist-notice><span>"),Xe=n.template("<span class=writeassist-muted>Thinking…"),et=n.template("<span class=writeassist-error>"),tt=n.template("<span class=writeassist-muted>/"),nt=n.template('<span class="writeassist-muted writeassist-model">via '),rt=n.template("<div class=writeassist-muted>Check `quickModel` / `smartModel` in the plugin options, or press Ctrl+. to retry."),it=n.template("<div class=writeassist-preview>"),ot=n.template('<div class=writeassist-panel><div class=writeassist-head><span class=writeassist-badge> · </span><span class=writeassist-grow></span><span class="writeassist-keys writeassist-muted"><span><kbd>Tab</kbd><kbd>Shift+Tab</kbd> next</span><span><kbd>Enter</kbd> accept</span><span><kbd>Ctrl+.</kbd> retry</span><span><kbd>Alt+.</kbd><kbd>Alt+,</kbd> effort</span><span><kbd>Esc</kbd> close</span></span><button class=writeassist-button title="Previous suggestion (Shift+Tab)">‹</button><button class=writeassist-button title="Next suggestion (Tab)">›</button><button class=writeassist-button title="Regenerate (Ctrl+.)">↻</button><button class=writeassist-button title="Close (Esc)">×</button></div><div class=writeassist-cards>'),st=n.template("<button class=writeassist-card><span class=writeassist-index></span><span class=writeassist-text>"),at=n.template("<div class=writeassist-settings-list><div>Quick: </div><div>Smart: </div><div>Local: </div><div>Fallbacks: "),lt=n.template('<div class=writeassist-settings-list><div>Install Ollama, then pull a tiny model:</div><code>ollama pull qwen2.5:0.5b</code><div>Then set <code>localModels</code> to <code>["ollama/qwen2.5:0.5b"]</code>.</div><div class=writeassist-settings-actions><button class=writeassist-button>Browse models</button><button class=writeassist-button>OpenCode models'),ct=n.template("<div class=writeassist-settings-list><div>");const he=[{name:"low",model:"quick",count:1},{name:"medium",model:"quick",count:3},{name:"high",model:"smart",count:5}];function dt(r){if(!Array.isArray(r)||r.length===0)return he;const i=[];for(const s of r){if(typeof s=="string"&&s.trim()){i.push({name:s.trim()});continue}if(!s||typeof s!="object")continue;const a=s,m=typeof a.name=="string"&&a.name.trim()?a.name.trim():`level ${i.length+1}`,u=typeof a.model=="string"&&a.model?a.model:void 0,p=typeof a.variant=="string"&&a.variant?a.variant:void 0,h=Number(a.count);i.push({name:m,model:u,variant:p,count:Number.isFinite(h)&&h>0?Math.min(6,Math.trunc(h)):void 0})}return i.length>0?i:he}const ut={open:!1,mode:"word",auto:!1,loading:!1,suggestions:[],index:0,base:""},pt=`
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
`,mt=H.Plugin.define({setup(r){const i=e=>r.options?.[e],s=i("autoWord")!==!1,a=Math.max(250,Number(i("autoWordDelay"))||900),m=Math.max(200,Number(i("refreshDelay"))||700),u=i("allow"),p=Array.isArray(u)?u.filter(e=>typeof e=="string"):[],h=i("lang"),k=typeof h=="string"?h:void 0,v=i("mapOnly")===!0,y=i("quickModel"),j=i("smartModel"),D=typeof y=="string"?y:void 0,L=typeof j=="string"?j:void 0,W=i("fallbackModels"),S=Array.isArray(W)?W.filter(e=>typeof e=="string"):[],ne=i("localModels"),G=Array.isArray(ne)?ne.filter(e=>typeof e=="string"):[],be=Math.max(1e4,Number(i("preferredTTL"))||3e5),_=dt(i("effortLevels")),X=i("effort"),we=(()=>{if(typeof X=="string"){const t=_.findIndex(o=>o.name===X);if(t>=0)return t}const e=Number(X);return Number.isInteger(e)&&e>=0&&e<_.length?e:Math.min(1,_.length-1)})(),[l,z]=g.createSignal(ut),[ee,xe]=g.createSignal(we),[te,re]=g.createSignal(),U={};let M,Q=0,N,Z,P;const O=()=>r.screen.current()?.composer,K=()=>_[ee()]??_[0];function Y(e,t=!1,o=1800){re({text:e,settings:t}),Z&&clearTimeout(Z),Z=setTimeout(()=>re(void 0),o)}function ie(e,t){N&&clearTimeout(N),N=setTimeout(()=>{N=void 0,e()},t)}function I(){Q++,z(e=>({...e,open:!1,loading:!1,error:void 0,suggestions:[]}))}function J(){const e=O()?.model();return e?{providerID:e.providerID,modelID:e.modelID,variant:e.variant}:void 0}function ve(e){const t=Number(i("count"));return Number.isFinite(t)&&t>0?Math.min(6,Math.trunc(t)):typeof K().count=="number"?K().count:e==="paragraph"?2:3}function ye(e){const t=K(),o=t.model??(e==="prompt"?"smart":"quick"),c=o==="quick"?E(D)??J():o==="smart"?E(L)??J():E(o)??J();if(c)return t.variant?{...c,variant:t.variant}:c}function ke(e){const t=U[e];if(t){if(Date.now()-t.at>be){delete U[e];return}return t.model}}function Ce(e){const t=ye(e),o=E(D),c=E(L);return Je([ke(e),...G.map(d=>E(d)),t,c,o,...S.map(d=>E(d)),J()])}function oe(e){return Math.min(6e4,2e3*2**Math.max(0,e-1))}function $e(){return M!==void 0&&Date.now()<M.until}function Se(e,t){const o=(M?.attempt??0)+1,c=Date.now()+oe(o),d=M===void 0;if(M={message:e,attempt:o,until:c},d){const f=Math.round(oe(o)/1e3);Y(`Completions unavailable: ${Te(e)} Retrying in ${f}s.`,!0,5e3)}t?I():z(f=>({...f,loading:!1,error:e}))}function _e(){M&&(M=void 0,Y("Completion model recovered."))}function Te(e){const t=e.replace(/\s+/g," ").trim();return t.length>140?`${t.slice(0,137)}…`:t}async function A(e,t={}){const o=O();if(!o)return;const c=o.text();if(!c.trim())return;const d=t.auto===!0;if(d&&$e())return;const f=d?1:ve(e),w=Ce(e),C=++Q;z({open:!0,mode:e,auto:d,loading:!0,suggestions:[],index:0,base:c});try{const x={mode:e,text:c,count:f,models:w,model:w[0]},q=await r.client.rpc(fe).complete(x);if(C!==Q)return;q?.model&&(U[e]={model:q.model,at:Date.now()}),_e();const B=Array.isArray(q?.suggestions)?q.suggestions.filter(T=>typeof T=="string"&&T.trim().length>0):[];z(T=>({...T,loading:!1,suggestions:B,index:0,open:B.length>0,model:q?.model??T.model}))}catch(x){if(C!==Q)return;Se(x instanceof Error?x.message:String(x),d)}}function se(e=g.untrack(l).index){const o=g.untrack(l).suggestions[e];if(!o)return;const c=O();c&&(P=o,c.setText(o),c.focus(),I())}function De(e){z(t=>({...t,index:e}))}function V(e){z(t=>t.suggestions.length>0?{...t,index:(t.index+e+t.suggestions.length)%t.suggestions.length}:t)}function ae(){const e=g.untrack(l);!e.open&&!e.error||A(e.mode,{auto:e.auto})}function le(e){const t=Math.max(0,Math.min(_.length-1,ee()+e));if(t===ee()){Y(`Effort: ${K().name} (${e>0?"maximum":"minimum"})`);return}xe(t);for(const d of Object.keys(U))delete U[d];const o=_[t];Y(`Effort: ${o.name}${o.count?` · ${o.count} suggestions`:""}`);const c=g.untrack(l);c.open&&A(c.mode,{auto:c.auto})}function Me(){if(typeof document>"u")return!0;const e=document.activeElement;if(!e)return!0;if(e instanceof HTMLTextAreaElement||e instanceof HTMLInputElement)return e.selectionStart===e.value.length&&e.selectionEnd===e.value.length;const t=window.getSelection();if(!t||t.rangeCount===0)return!0;if(!t.isCollapsed)return!1;const o=t.getRangeAt(0);if(!e.contains(o.endContainer))return!0;const c=document.createRange();return c.selectNodeContents(e),o.compareBoundaryPoints(Range.END_TO_END,c)===0}const Ie=new Set([",",".",";",":","!","?"]);function Ae(){const e=O();if(!e?.focused())return;const t=e.text();if(!(!t||/\s$/.test(t))&&/[A-Za-z'’-]$/.test(t)&&Me())return{target:e,text:t}}async function qe(e){try{const t=await r.client.rpc(fe).correct({text:e,lang:k});return typeof t?.text=="string"?t.text:void 0}catch{return}}function Ee(e,t){const o=Ae();if(!o)return;const{target:c,text:d}=o,f=He(d,{allow:p,lang:k,mapOnly:v});if(f!==d){t?.preventDefault(),t?.stopPropagation(),P=f+e,c.setText(f+e),I();return}const w=d+e;qe(d).then(C=>{if(!C||C===d)return;const x=O();!x||x.text()!==w||(P=C+e,x.setText(C+e))})}function ce(e){if(e.defaultPrevented||e.isComposing||e.ctrlKey||e.metaKey||e.altKey)return;const t=e.key;t!==" "&&!Ie.has(t)||Ee(t,e)}typeof document<"u"&&document.addEventListener("keydown",ce,!0);const $=e=>r.add(H.Command,e);$(()=>({id:"complete-word",title:"Complete word",section:"prompt",bind:"ctrl+space",editable:!0,run:()=>{A("word")}})),$(()=>({id:"complete-paragraph",title:"Complete paragraph",section:"prompt",bind:"ctrl+shift+space",editable:!0,run:()=>{A("paragraph")}})),$(()=>({id:"complete-prompt",title:"Complete prompt",section:"prompt",bind:"ctrl+alt+space",editable:!0,run:()=>{A("prompt")}})),$(()=>({id:"next-suggestion",title:"Next completion",section:"prompt",bind:"tab",editable:!0,hidden:!0,enabled:l().open&&l().suggestions.length>0,run:()=>V(1)})),$(()=>({id:"previous-suggestion",title:"Previous completion",section:"prompt",bind:"shift+tab",editable:!0,hidden:!0,enabled:l().open&&l().suggestions.length>0,run:()=>V(-1)})),$(()=>({id:"accept-suggestion",title:"Accept completion",section:"prompt",bind:"enter",editable:!0,hidden:!0,enabled:l().open&&l().suggestions.length>0,run:()=>se()})),$(()=>({id:"dismiss-suggestion",title:"Dismiss completion",section:"prompt",bind:"escape",editable:!0,hidden:!0,enabled:l().open,run:()=>I()})),$(()=>({id:"regenerate-suggestion",title:"Regenerate completion",section:"prompt",bind:"ctrl+.",editable:!0,hidden:!0,enabled:l().open||l().error!==void 0,run:()=>ae()})),$(()=>({id:"increase-effort",title:"Increase completion effort",section:"prompt",bind:"alt+.",editable:!0,run:()=>le(1)})),$(()=>({id:"decrease-effort",title:"Decrease completion effort",section:"prompt",bind:"alt+,",editable:!0,run:()=>le(-1)}));function je(){return g.createEffect(g.on(()=>r.screen.current()?.composer.text()??"",e=>{if(P!==void 0&&e===P){P=void 0;return}const t=g.untrack(l);if(!e){t.open&&I();return}const o=O();if(o){if(/[\s`]$/.test(e)){t.open&&t.auto&&I();return}if(t.open){if(t.error!==void 0)return;ie(()=>{const c=g.untrack(l);c.open&&c.base!==e&&A(c.mode,{auto:c.auto})},m);return}s&&o.focused()&&(e.length<2||!/[A-Za-z'’-]$/.test(e)||ie(()=>{g.untrack(l).open||A("word",{auto:!0})},a))}},{defer:!0})),g.onCleanup(()=>{N&&clearTimeout(N),Z&&clearTimeout(Z)}),[n.createComponent(g.Show,{get when(){return te()},get children(){var e=Ge(),t=e.firstChild;return n.insert(t,()=>te().text),n.insert(e,n.createComponent(g.Show,{get when(){return te().settings},get children(){var o=Ve();return o.$$click=()=>r.layout.settings("writeassist"),o}}),null),e}}),n.createComponent(Le,{})]}function Le(){const e=()=>l().suggestions[l().index],t=()=>l().mode==="word"?"Word":l().mode==="paragraph"?"Paragraph":"Prompt",o=()=>{const d=l().model;return d?`${d.providerID}/${d.modelID}`:""},c=d=>l().mode!=="word"?d:Qe(l().base,d)||d;return n.createComponent(g.Show,{get when(){return l().open||l().error!==void 0},get children(){var d=ot(),f=d.firstChild,w=f.firstChild,C=w.firstChild,x=w.nextSibling,q=x.nextSibling,B=q.nextSibling,T=B.nextSibling,de=T.nextSibling,Ne=de.nextSibling,ue=f.nextSibling;return n.insert(w,t,C),n.insert(w,()=>K().name,null),n.insert(w,()=>l().auto?" · auto":"",null),n.insert(f,n.createComponent(g.Show,{get when(){return l().loading},get children(){return Xe()}}),x),n.insert(f,n.createComponent(g.Show,{get when(){return l().error!==void 0},get children(){var b=et();return n.insert(b,()=>l().error),n.effect(()=>n.setAttribute(b,"title",l().error)),b}}),x),n.insert(f,n.createComponent(g.Show,{get when(){return n.memo(()=>!l().loading&&l().error===void 0)()&&l().suggestions.length>0},get children(){var b=tt(),F=b.firstChild;return n.insert(b,()=>l().index+1,F),n.insert(b,()=>l().suggestions.length,null),b}}),x),n.insert(f,n.createComponent(g.Show,{get when(){return l().model!==void 0},get children(){var b=nt();return b.firstChild,n.insert(b,o,null),n.effect(()=>n.setAttribute(b,"title",o())),b}}),x),B.$$click=()=>V(-1),T.$$click=()=>V(1),de.$$click=()=>ae(),Ne.$$click=()=>I(),n.insert(d,n.createComponent(g.Show,{get when(){return n.memo(()=>l().error!==void 0)()&&l().suggestions.length===0},get children(){return rt()}}),ue),n.insert(ue,n.createComponent(g.For,{get each(){return l().suggestions},children:(b,F)=>(()=>{var R=st(),pe=R.firstChild,Pe=pe.nextSibling;return R.addEventListener("mouseenter",()=>De(F())),R.$$click=()=>se(F()),n.setAttribute(R,"title",b),n.insert(pe,()=>F()+1),n.insert(Pe,()=>c(b)),n.effect(()=>R.classList.toggle("writeassist-card-active",F()===l().index)),R})()})),n.insert(d,n.createComponent(g.Show,{get when(){return e()},get children(){var b=it();return n.insert(b,e),b}}),null),d}})}function ze(){const e=r.ui;return n.createComponent(e.SettingsLayout,{title:"WriteAssist",description:"Autocorrect and model-backed completions for prompts.",get children(){return[n.createComponent(e.SettingsSection,{title:"Models",get children(){return[n.createComponent(e.SettingsRow,{id:"models",title:"Completion models",description:"Set quickModel, smartModel, localModels and fallbackModels in opencode.json.",get children(){var t=at(),o=t.firstChild;o.firstChild;var c=o.nextSibling;c.firstChild;var d=c.nextSibling;d.firstChild;var f=d.nextSibling;return f.firstChild,n.insert(o,D??"composer model",null),n.insert(c,L??"composer model",null),n.insert(d,(()=>{var w=n.memo(()=>G.length>0);return()=>w()?G.join(", "):"none"})(),null),n.insert(f,(()=>{var w=n.memo(()=>S.length>0);return()=>w()?S.join(", "):"none"})(),null),t}}),n.createComponent(e.SettingsRow,{id:"download",title:"Download a small local model",description:"Completions do not need much juice, so a tiny model is enough.",get children(){var t=lt(),o=t.firstChild,c=o.nextSibling,d=c.nextSibling,f=d.nextSibling,w=f.firstChild,C=w.nextSibling;return w.$$click=()=>r.system.openExternal("https://ollama.com/library/qwen2.5"),C.$$click=()=>r.system.openExternal("https://opencode.ai/docs/models"),t}})]}}),n.createComponent(e.SettingsSection,{title:"Effort",get children(){return n.createComponent(e.SettingsRow,{id:"effort",title:"Effort levels",description:"Alt+. and Alt+, cycle these levels; each level can pick a model, variant and suggestion count.",get children(){var t=ct(),o=t.firstChild;return n.insert(o,()=>_.map(c=>c.name).join(" → ")),t}})}})]}})}return r.add(H.SettingsPage,{id:"writeassist",icon:"settings-gear",get title(){return"WriteAssist"},entries:[{id:"models",title:"Completion models",keywords:"quick smart local fallback"},{id:"download",title:"Download a small local model",keywords:"ollama free tiny"},{id:"effort",title:"Effort levels",keywords:"effort hotkey"}],render:()=>n.createComponent(ze,{})}),r.add(H.Style,pt),r.add(H.Slot,{at:"window.bottom",render:()=>n.createComponent(je,{})}),()=>{typeof document<"u"&&document.removeEventListener("keydown",ce,!0)}}});n.delegateEvents(["click"]);exports.default=mt;
