"use strict";Object.defineProperties(exports,{__esModule:{value:!0},[Symbol.toStringTag]:{value:"Module"}});const n=require("solid-js/web"),Y=require("@opencode/plugin/gui"),m=require("solid-js"),nt=require("@opencode/plugin/rpc"),rt={teh:"the",hte:"the",thier:"their",recieve:"receive",recieved:"received",recieving:"receiving",reicive:"receive",reicived:"received",reiciving:"receiving",reiceve:"receive",recive:"receive",receve:"receive",recevie:"receive",beleive:"believe",beleived:"believed",acheive:"achieve",acheived:"achieved",percieve:"perceive",concieve:"conceive",decieve:"deceive",feild:"field",yeild:"yield",sheild:"shield",wieght:"weight",seperate:"separate",definately:"definitely",occured:"occurred",wierd:"weird",adn:"and",waht:"what",jsut:"just",alot:"a lot",untill:"until",becuase:"because",beacuse:"because",freind:"friend",tommorow:"tomorrow",togehter:"together",neccessary:"necessary",accross:"across",agressive:"aggressive",apparant:"apparent",begining:"beginning",calender:"calendar",comitted:"committed",concensus:"consensus",dependancy:"dependency",existense:"existence",foriegn:"foreign",gaurd:"guard",happend:"happened",immediatly:"immediately",independant:"independent",knowlege:"knowledge",liesure:"leisure",maintenence:"maintenance",occassion:"occasion",persistant:"persistent",priviledge:"privilege",questionaire:"questionnaire",recomend:"recommend",refered:"referred",relevent:"relevant",responsability:"responsibility",succesful:"successful",sucess:"success",threshhold:"threshold",wich:"which",micheal:"michael",autocorect:"autocorrect",dont:"don't",doesnt:"doesn't",isnt:"isn't",wasnt:"wasn't",wouldnt:"wouldn't",couldnt:"couldn't",shouldnt:"shouldn't",youre:"you're",theyre:"they're",thats:"that's"},Se=new Set(`opencode subq savant omer npm npx bun deno nodejs typescript javascript tsx jsx json jsonc yaml toml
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
  anthropic openai gemini claude gpt llama mistral subquadratic`.split(/\s+/).filter(Boolean)),it=/[A-Za-z][A-Za-z'’-]*/g;function ot(i){const o=[],s=c=>{for(const g of i.matchAll(c)){const d=g.index??0;o.push([d,d+g[0].length])}};return s(/`[^`]*`/g),s(/(?:https?|ftp):\/\/\S+/g),s(/(?:^|\s)[~./][^\s]*/g),s(/\S*[/\\]\S*/g),s(/\S*[0-9_]\S*/g),s(/@\S+/g),s(/\b\w+\.\w+\b/g),o}function st(i,o,s){return s.some(([c,g])=>i<g&&o>c)}function Te(i,o){return i.length>1&&i===i.toUpperCase()?o.toUpperCase():i[0]===i[0]?.toUpperCase()?o[0]?.toUpperCase()+o.slice(1):o}function at(i,o){const s=i.length+1,c=o.length+1,g=Array.from({length:s},(d,f)=>{const v=new Array(c).fill(0);return v[0]=f,v});for(let d=0;d<c;d++)g[0][d]=d;for(let d=1;d<s;d++)for(let f=1;f<c;f++){const v=i[d-1]===o[f-1]?0:1;g[d][f]=Math.min(g[d-1][f]+1,g[d][f-1]+1,g[d-1][f-1]+v),d>1&&f>1&&i[d-1]===o[f-2]&&i[d-2]===o[f-1]&&(g[d][f]=Math.min(g[d][f],g[d-2][f-2]+1))}return g[s-1][c-1]}function lt(i,o){const s=i.toLowerCase();let c,g=Number.POSITIVE_INFINITY;for(const f of o){if(!/^[A-Za-z']+$/.test(f))continue;const v=f.toLowerCase();if(v.length<s.length&&s.startsWith(v))continue;const y=at(s,v);y<g&&(c=f,g=y)}if(!c)return;const d=s.length>=7&&c.toLowerCase().slice(0,3)===s.slice(0,3)?2:1;return g<=d?c:void 0}function ct(i,o){const s=ot(i),c=o.allow?new Set([...Se,...[...o.allow].map(y=>y.toLowerCase())]):Se,d=!o.mapOnly&&o.suggest&&[...i].every(y=>y.charCodeAt(0)<=127)&&o.suggest?o.suggest(i):new Map,f=[];for(const y of i.matchAll(it)){const $=y[0],_=y.index??0,U=_+$.length;if(st(_,U,s))continue;const P=$.toLowerCase().replace(/’/g,"'"),B=rt[P];if(B){f.push({start:_,end:U,text:Te($,B)});continue}if(c.has(P))continue;const F=/[A-Z]/.test($);if(F&&!(_===0||/[.!?:;]\s*$/.test(i.slice(0,_)))||$.length<3||!/[aeiou]/i.test($))continue;const I=lt($,d.get(_)??[]);I&&I.toLowerCase()!==P&&(F&&I[0].toLowerCase()!==$[0].toLowerCase()||f.push({start:_,end:U,text:Te($,I)}))}let v=i;for(const y of f.sort(($,_)=>_.start-$.start))v=v.slice(0,y.start)+y.text+v.slice(y.end);return v}function dt(i,o={}){if(!i||i.length>2e4)return i;let s=!1;return i.split(`
`).map(c=>/^\s*(?:```|~~~)/.test(c)?(s=!s,c):s?c:ct(c,o)).join(`
`)}function ut(i,o){let s=0;const c=Math.min(i.length,o.length);for(;s<c&&i[s]===o[s];)s++;return o.slice(s).trimStart()}function z(i){if(!i)return;const o=i.indexOf("/");if(!(o<=0||o===i.length-1))return{providerID:i.slice(0,o),modelID:i.slice(o+1)}}function pt(i){return`${i.providerID}/${i.modelID}${i.variant?`#${i.variant}`:""}`}function mt(i){const o=new Set,s=[];for(const c of i){if(!c?.providerID||!c.modelID)continue;const g=pt(c);o.has(g)||(o.add(g),s.push(c))}return s}const _e=nt.Rpc.define({id:"writeassist.complete",methods:{complete:{input:{type:"object",properties:{mode:{type:"string",enum:["word","paragraph","prompt"]},text:{type:"string"},count:{type:"integer",minimum:1,maximum:6},hint:{type:"string"},models:{type:"array",items:{type:"object",properties:{providerID:{type:"string"},modelID:{type:"string"},variant:{type:"string"}},required:["providerID","modelID"]}},model:{type:"object",properties:{providerID:{type:"string"},modelID:{type:"string"},variant:{type:"string"}},required:["providerID","modelID"]}},required:["mode","text"]},output:{type:"object",properties:{suggestions:{type:"array",items:{type:"string"}},model:{type:"object",properties:{providerID:{type:"string"},modelID:{type:"string"},variant:{type:"string"}},required:["providerID","modelID"]}},required:["suggestions"]}},correct:{input:{type:"object",properties:{text:{type:"string"},lang:{type:"string"}},required:["text"]},output:{type:"object",properties:{text:{type:"string"}},required:["text"]}}},events:{}});var ft=n.template("<button type=button class=writeassist-button>Model settings"),gt=n.template("<div class=writeassist-notice><span>"),ht=n.template("<span class=writeassist-spinner>"),bt=n.template("<span class=writeassist-muted>"),wt=n.template("<span class=writeassist-error>"),vt=n.template("<span class=writeassist-muted>/"),xt=n.template('<span class="writeassist-muted writeassist-model">via '),yt=n.template("<div class=writeassist-muted>Check `quickModel` / `smartModel` in the plugin options, or press Ctrl+. to retry."),kt=n.template("<div class=writeassist-preview>"),Ct=n.template('<div class=writeassist-panel><div class=writeassist-head><span class=writeassist-badge> · </span><span class=writeassist-grow></span><span class="writeassist-keys writeassist-muted"><span><kbd>Tab</kbd><kbd>Shift+Tab</kbd> next</span><span><kbd>Enter</kbd> accept</span><span><kbd>Ctrl+.</kbd> retry</span><span><kbd>Alt+.</kbd><kbd>Alt+,</kbd> effort</span><span><kbd>Esc</kbd> close</span></span><button type=button class=writeassist-button title="Previous suggestion (Shift+Tab)">‹</button><button type=button class=writeassist-button title="Next suggestion (Tab)">›</button><button type=button class=writeassist-button title="Regenerate (Ctrl+.)">↻</button><button type=button class=writeassist-button title="Close (Esc)">×</button></div><div class=writeassist-cards>'),$t=n.template("<button type=button class=writeassist-card><span class=writeassist-index></span><span class=writeassist-text>"),St=n.template("<div class=writeassist-settings-list><div>Quick: </div><div>Smart: </div><div>Local: </div><div>Fallbacks: "),Tt=n.template('<div class=writeassist-settings-list><div>Install Ollama, then pull a tiny model:</div><code>ollama pull qwen2.5:0.5b</code><div>Then set <code>localModels</code> to <code>["ollama/qwen2.5:0.5b"]</code>.</div><div class=writeassist-settings-actions><button type=button class=writeassist-button>Browse models</button><button type=button class=writeassist-button>OpenCode models'),_t=n.template("<div class=writeassist-settings-list><div>");const De=[{name:"low",model:"quick",count:1},{name:"medium",model:"quick",count:3},{name:"high",model:"smart",count:5}];function Dt(i){if(!Array.isArray(i)||i.length===0)return De;const o=[];for(const s of i){if(typeof s=="string"&&s.trim()){o.push({name:s.trim()});continue}if(!s||typeof s!="object")continue;const c=s,g=typeof c.name=="string"&&c.name.trim()?c.name.trim():`level ${o.length+1}`,d=typeof c.model=="string"&&c.model?c.model:void 0,f=typeof c.variant=="string"&&c.variant?c.variant:void 0,v=Number(c.count);o.push({name:g,model:d,variant:f,count:Number.isFinite(v)&&v>0?Math.min(6,Math.trunc(v)):void 0})}return o.length>0?o:De}const Mt={open:!1,mode:"word",auto:!1,loading:!1,suggestions:[],index:0,base:""},It=`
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
`,Et=Y.Plugin.define({setup(i){const o=e=>i.options?.[e],s=o("autoWord")!==!1,c=Math.max(250,Number(o("autoWordDelay"))||900),g=Math.max(200,Number(o("refreshDelay"))||700),d=o("allow"),f=Array.isArray(d)?d.filter(e=>typeof e=="string"):[],v=o("lang"),y=typeof v=="string"?v:void 0,$=o("mapOnly")===!0,_=typeof matchMedia=="function"&&matchMedia("(pointer: coarse)").matches,U=o("autocorrectTouch")===!0,P=o("quickModel"),B=o("smartModel"),F=typeof P=="string"?P:void 0,I=typeof B=="string"?B:void 0,de=o("fallbackModels"),ne=Array.isArray(de)?de.filter(e=>typeof e=="string"):[],ue=o("localModels"),re=Array.isArray(ue)?ue.filter(e=>typeof e=="string"):[],Me=Math.max(1e4,Number(o("preferredTTL"))||3e5),E=Dt(o("effortLevels")),ie=o("effort"),Ie=(()=>{if(typeof ie=="string"){const t=E.findIndex(r=>r.name===ie);if(t>=0)return t}const e=Number(ie);return Number.isInteger(e)&&e>=0&&e<E.length?e:0})(),[a,O]=m.createSignal(Mt),[oe,Ee]=m.createSignal(Ie),[se,pe]=m.createSignal(),Z={},ae={};let M,le=0,J=0,R,Q,W;const A=()=>i.screen.current()?.composer,G=()=>E[oe()]??E[0];function V(e,t=!1,r=1800){pe({text:e,settings:t}),Q&&clearTimeout(Q),Q=setTimeout(()=>pe(void 0),r)}function me(e,t){R&&clearTimeout(R),R=setTimeout(()=>{R=void 0,e()},t)}function q(){J++,O(e=>({...e,open:!1,loading:!1,error:void 0,suggestions:[]}))}function X(){const e=A()?.model();return e?{providerID:e.providerID,modelID:e.modelID,variant:e.variant}:void 0}function Ae(e){const t=Number(o("count"));if(Number.isFinite(t)&&t>0)return Math.min(6,Math.trunc(t));const r=G().count;return typeof r=="number"?r:e==="paragraph"?2:3}function qe(e){const t=G(),r=t.model??(e==="prompt"?"smart":"quick"),l=r==="quick"?z(F)??X():r==="smart"?z(I)??X():z(r)??X();if(l)return t.variant?{...l,variant:t.variant}:l}function Le(e){const t=Z[e];if(t){if(Date.now()-t.at>Me){delete Z[e];return}return t.model}}function je(e){const t=qe(e),r=z(F),l=z(I);return mt([Le(e),...re.map(p=>z(p)),t,l,r,...ne.map(p=>z(p)),X()])}function fe(e){return Math.min(6e4,2e3*2**Math.max(0,e-1))}function ge(){M!==void 0&&Date.now()>=M.until&&(M=void 0)}function Ne(){return ge(),M!==void 0}function ze(e,t){ge();const r=(M?.attempt??0)+1,l=Date.now()+fe(r),p=M===void 0;if(M={message:e,attempt:r,until:l},p){const x=Math.round(fe(r)/1e3);V(`Completions unavailable: ${Fe(e)} Retrying in ${x}s.`,!0,5e3)}t?q():O(x=>({...x,loading:!1,error:e}))}function Pe(){M&&(M=void 0,V("Completion model recovered."))}function Fe(e){const t=e.replace(/\s+/g," ").trim();return t.length>140?`${t.slice(0,137)}…`:t}function Oe(e){const t=ae[e];if(!t||t.length===0)return 1500;const r=[...t].sort((p,x)=>p-x),l=r.length>>1;return Math.round(r.length%2===1?r[l]:(r[l-1]+r[l])/2)}function Re(e,t){const r=ae[e]??[];r.push(t),r.length>5&&r.shift(),ae[e]=r}async function L(e,t={}){const r=A();if(!r)return;const l=r.text();if(!l.trim())return;const p=t.auto===!0;if(p&&Ne())return;const x=je(e);if(x.length===0){V("No completion model configured. Set quickModel or smartModel.",!0);return}const k=p?1:Ae(e),C=++J,u=Date.now();O({open:!0,mode:e,auto:p,loading:!0,suggestions:[],index:0,base:l,startedAt:u,eta:Oe(e),duration:void 0});try{const h={mode:e,text:l,count:k,models:x,model:x[0]},b=await i.client.rpc(_e).complete(h);if(C!==J)return;const S=Date.now()-u;Re(e,S),b?.model&&(Z[e]={model:b.model,at:Date.now()}),Pe();const T=Array.isArray(b?.suggestions)?b.suggestions.filter(N=>typeof N=="string"&&N.trim().length>0):[];O(N=>({...N,loading:!1,suggestions:T,index:0,open:T.length>0,model:b?.model??N.model,duration:S,eta:void 0}))}catch(h){if(C!==J)return;ze(h instanceof Error?h.message:String(h),p)}}function he(e=m.untrack(a).index){const r=m.untrack(a).suggestions[e];if(!r)return;const l=A();l&&(W=r,l.setText(r),l.focus(),q())}function We(e){O(t=>({...t,index:e}))}function ee(e){O(t=>t.suggestions.length>0?{...t,index:(t.index+e+t.suggestions.length)%t.suggestions.length}:t)}function be(){const e=m.untrack(a);!e.open&&!e.error||L(e.mode,{auto:e.auto})}function ce(e){const t=Math.max(0,Math.min(E.length-1,oe()+e));if(t===oe()){V(`Effort: ${G().name} (${e>0?"maximum":"minimum"})`);return}Ee(t);for(const p of Object.keys(Z))delete Z[p];const r=E[t];V(`Effort: ${r.name}${r.count?` · ${r.count} suggestions`:""}`);const l=m.untrack(a);l.open&&L(l.mode,{auto:l.auto})}function He(){if(typeof document>"u")return!0;const e=document.activeElement;if(!e)return!0;if(e instanceof HTMLTextAreaElement||e instanceof HTMLInputElement)return e.selectionStart===e.value.length&&e.selectionEnd===e.value.length;const t=window.getSelection();if(!t||t.rangeCount===0)return!0;if(!t.isCollapsed)return!1;const r=t.getRangeAt(0);if(!e.contains(r.endContainer))return!0;const l=document.createRange();return l.selectNodeContents(e),r.compareBoundaryPoints(Range.END_TO_END,l)===0}const Ke=new Set([",",".",";",":","!","?"]),te=/[\p{L}\p{M}'’-]+$/u;function Ue(){if(typeof document>"u")return;const e=document.activeElement;if(e instanceof HTMLTextAreaElement||e instanceof HTMLInputElement||e instanceof HTMLElement&&e.isContentEditable)return e}function Be(e){return e instanceof HTMLTextAreaElement||e instanceof HTMLInputElement?e.value:e.innerText??e.textContent??void 0}function we(e){if(e.focused())return!0;const t=Ue();if(!t)return!1;const r=Be(t);return r!==void 0&&r.trimEnd()===e.text().trimEnd()}function Ze(){const e=A();if(!e||!we(e))return;const t=e.text();if(!(!t||/\s$/.test(t))&&te.test(t)&&He())return{target:e,text:t}}async function Qe(e){try{const t=await i.client.rpc(_e).correct({text:e,lang:y});return typeof t?.text=="string"?t.text:void 0}catch{return}}const j=new Map;function Ve(e,t){if(!j.has(e)&&j.size>=200){const r=j.keys().next().value;r!==void 0&&j.delete(r)}j.set(e,t)}function Ye(e,t){const r=Ze();if(!r)return;const{target:l,text:p}=r,x=dt(p,{allow:f,lang:y,mapOnly:$});if(x!==p){t?.preventDefault(),t?.stopPropagation(),W=x+e,l.setText(x+e),q();return}const k=p.search(te),C=k>=0?p.slice(k):"";if(!C)return;const u=h=>{if(!h||h===C)return;const b=A();if(!b)return;const S=b.text();if(!S.startsWith(p.slice(0,k)+C))return;const T=S.slice(0,k)+h+S.slice(k+C.length);W=T,b.setText(T)};if(j.has(C)){u(j.get(C));return}Qe(p).then(h=>{if(h===void 0)return;const b=te.exec(h)?.[0];Ve(C,b),u(b)})}function ve(e){if(e.defaultPrevented||e.isComposing)return;const t=e.key;if(e.altKey&&!e.ctrlKey&&!e.metaKey&&(t==="."||t===",")){const r=A();if(!r||!we(r)||(e.preventDefault(),e.stopPropagation(),e.repeat))return;le=Date.now(),ce(t==="."?1:-1);return}e.ctrlKey||e.metaKey||e.altKey||t!==" "&&!Ke.has(t)||_&&!U||Ye(t,e)}typeof document<"u"&&document.addEventListener("keydown",ve,!0);const D=e=>i.add(Y.Command,e);D(()=>({id:"complete-word",title:"Complete word",section:"prompt",bind:"ctrl+space",editable:!0,run:()=>{L("word")}})),D(()=>({id:"complete-paragraph",title:"Complete paragraph",section:"prompt",bind:"ctrl+shift+space",editable:!0,run:()=>{L("paragraph")}})),D(()=>({id:"complete-prompt",title:"Complete prompt",section:"prompt",bind:"ctrl+alt+space",editable:!0,run:()=>{L("prompt")}})),D(()=>({id:"next-suggestion",title:"Next completion",section:"prompt",bind:"tab",editable:!0,hidden:!0,enabled:a().open&&a().suggestions.length>0,run:()=>ee(1)})),D(()=>({id:"previous-suggestion",title:"Previous completion",section:"prompt",bind:"shift+tab",editable:!0,hidden:!0,enabled:a().open&&a().suggestions.length>0,run:()=>ee(-1)})),D(()=>({id:"accept-suggestion",title:"Accept completion",section:"prompt",bind:"enter",editable:!0,hidden:!0,enabled:a().open&&a().suggestions.length>0,run:()=>he()})),D(()=>({id:"dismiss-suggestion",title:"Dismiss completion",section:"prompt",bind:"escape",editable:!0,hidden:!0,enabled:a().open,run:()=>q()})),D(()=>({id:"regenerate-suggestion",title:"Regenerate completion",section:"prompt",bind:"ctrl+.",editable:!0,hidden:!0,enabled:a().open||a().error!==void 0,run:()=>be()})),D(()=>({id:"increase-effort",title:"Increase completion effort",section:"prompt",bind:"alt+.",editable:!0,run:()=>{Date.now()-le<250||ce(1)}})),D(()=>({id:"decrease-effort",title:"Decrease completion effort",section:"prompt",bind:"alt+,",editable:!0,run:()=>{Date.now()-le<250||ce(-1)}}));function Je(){return m.createEffect(m.on(()=>i.screen.current()?.composer.text()??"",e=>{if(W!==void 0&&e===W){W=void 0;return}const t=m.untrack(a);if(!e){t.open&&q();return}const r=A();if(r){if(/[\s`]$/.test(e)){t.open&&t.auto&&q();return}if(t.open){if(t.error!==void 0)return;me(()=>{const l=m.untrack(a);l.open&&l.base!==e&&L(l.mode,{auto:l.auto})},g);return}s&&r.focused()&&(e.length<2||!te.test(e)||me(()=>{m.untrack(a).open||L("word",{auto:!0})},c))}},{defer:!0})),m.onCleanup(()=>{R&&clearTimeout(R),Q&&clearTimeout(Q)}),[n.createComponent(m.Show,{get when(){return se()},get children(){var e=gt(),t=e.firstChild;return n.insert(t,()=>se()?.text),n.insert(e,n.createComponent(m.Show,{get when(){return se()?.settings},get children(){var r=ft();return r.$$click=()=>i.layout.settings("writeassist"),r}}),null),e}}),n.createComponent(Ge,{})]}function Ge(){const e=()=>a().suggestions[a().index],t=()=>a().mode==="word"?"Word":a().mode==="paragraph"?"Paragraph":"Prompt",r=()=>{const u=a().model;return u?`${u.providerID}/${u.modelID}`:""},l=u=>a().mode!=="word"?u:ut(a().base,u)||u,[p,x]=m.createSignal(0);m.createEffect(m.on(()=>a().loading,u=>{if(!u)return;const h=setInterval(()=>x(b=>b+1),250);m.onCleanup(()=>clearInterval(h))}));const k=()=>{p();const u=a().startedAt;return u?Math.max(0,Date.now()-u):0},C=()=>{const u=a();if(u.loading){const b=k(),S=u.eta??0;return S>0&&b>S?`${(b/1e3).toFixed(1)}s · slower than usual`:`${(b/1e3).toFixed(1)}s / ~${(Math.max(S,b)/1e3).toFixed(1)}s`}if(u.error!==void 0||u.duration===void 0)return"";const h=u.suggestions.length;return`${h} suggestion${h===1?"":"s"} in ${(u.duration/1e3).toFixed(1)}s`};return n.createComponent(m.Show,{get when(){return a().open||a().error!==void 0},get children(){var u=Ct(),h=u.firstChild,b=h.firstChild,S=b.firstChild,T=b.nextSibling,N=T.nextSibling,xe=N.nextSibling,ye=xe.nextSibling,ke=ye.nextSibling,et=ke.nextSibling,Ce=h.nextSibling;return n.insert(b,t,S),n.insert(b,()=>G().name,null),n.insert(b,()=>a().auto?" · auto":"",null),n.insert(h,n.createComponent(m.Show,{get when(){return a().loading},get children(){return ht()}}),T),n.insert(h,n.createComponent(m.Show,{get when(){return C()},get children(){var w=bt();return n.insert(w,C),w}}),T),n.insert(h,n.createComponent(m.Show,{get when(){return a().error!==void 0},get children(){var w=wt();return n.insert(w,()=>a().error),n.effect(()=>n.setAttribute(w,"title",a().error)),w}}),T),n.insert(h,n.createComponent(m.Show,{get when(){return n.memo(()=>!a().loading&&a().error===void 0)()&&a().suggestions.length>0},get children(){var w=vt(),H=w.firstChild;return n.insert(w,()=>a().index+1,H),n.insert(w,()=>a().suggestions.length,null),w}}),T),n.insert(h,n.createComponent(m.Show,{get when(){return a().model!==void 0},get children(){var w=xt();return w.firstChild,n.insert(w,r,null),n.effect(()=>n.setAttribute(w,"title",r())),w}}),T),xe.$$click=()=>ee(-1),ye.$$click=()=>ee(1),ke.$$click=()=>be(),et.$$click=()=>q(),n.insert(u,n.createComponent(m.Show,{get when(){return n.memo(()=>a().error!==void 0)()&&a().suggestions.length===0},get children(){return yt()}}),Ce),n.insert(Ce,n.createComponent(m.For,{get each(){return a().suggestions},children:(w,H)=>(()=>{var K=$t(),$e=K.firstChild,tt=$e.nextSibling;return K.addEventListener("mouseenter",()=>We(H())),K.$$click=()=>he(H()),n.setAttribute(K,"title",w),n.insert($e,()=>H()+1),n.insert(tt,()=>l(w)),n.effect(()=>K.classList.toggle("writeassist-card-active",H()===a().index)),K})()})),n.insert(u,n.createComponent(m.Show,{get when(){return e()},get children(){var w=kt();return n.insert(w,e),w}}),null),u}})}function Xe(){const e=i.ui;return n.createComponent(e.SettingsLayout,{title:"WriteAssist",description:"Autocorrect and model-backed completions for prompts.",get children(){return[n.createComponent(e.SettingsSection,{title:"Models",get children(){return[n.createComponent(e.SettingsRow,{id:"models",title:"Completion models",description:"Set quickModel, smartModel, localModels and fallbackModels in opencode.json.",get children(){var t=St(),r=t.firstChild;r.firstChild;var l=r.nextSibling;l.firstChild;var p=l.nextSibling;p.firstChild;var x=p.nextSibling;return x.firstChild,n.insert(r,F??"composer model",null),n.insert(l,I??"composer model",null),n.insert(p,(()=>{var k=n.memo(()=>re.length>0);return()=>k()?re.join(", "):"none"})(),null),n.insert(x,(()=>{var k=n.memo(()=>ne.length>0);return()=>k()?ne.join(", "):"none"})(),null),t}}),n.createComponent(e.SettingsRow,{id:"download",title:"Download a small local model",description:"Completions do not need much juice, so a tiny model is enough.",get children(){var t=Tt(),r=t.firstChild,l=r.nextSibling,p=l.nextSibling,x=p.nextSibling,k=x.firstChild,C=k.nextSibling;return k.$$click=()=>i.system.openExternal("https://ollama.com/library/qwen2.5"),C.$$click=()=>i.system.openExternal("https://opencode.ai/docs/models"),t}})]}}),n.createComponent(e.SettingsSection,{title:"Effort",get children(){return n.createComponent(e.SettingsRow,{id:"effort",title:"Effort levels",description:"Alt+. and Alt+, cycle these levels; each level can pick a model, variant and suggestion count.",get children(){var t=_t(),r=t.firstChild;return n.insert(r,()=>E.map(l=>l.name).join(" → ")),t}})}})]}})}return i.add(Y.SettingsPage,{id:"writeassist",icon:"settings-gear",get title(){return"WriteAssist"},entries:[{id:"models",title:"Completion models",keywords:"quick smart local fallback"},{id:"download",title:"Download a small local model",keywords:"ollama free tiny"},{id:"effort",title:"Effort levels",keywords:"effort hotkey"}],render:()=>n.createComponent(Xe,{})}),i.add(Y.Style,It),i.add(Y.Slot,{at:"window.bottom",render:()=>n.createComponent(Je,{})}),()=>{typeof document<"u"&&document.removeEventListener("keydown",ve,!0)}}});n.delegateEvents(["click"]);exports.default=Et;
