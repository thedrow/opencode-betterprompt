"use strict";Object.defineProperties(exports,{__esModule:{value:!0},[Symbol.toStringTag]:{value:"Module"}});const s=require("solid-js/web"),J=require("@opencode/plugin/gui"),m=require("solid-js"),Ce=require("@opencode/plugin/rpc"),$e={teh:"the",hte:"the",thier:"their",recieve:"receive",recieved:"received",recieving:"receiving",seperate:"separate",definately:"definitely",occured:"occurred",wierd:"weird",adn:"and",waht:"what",jsut:"just",alot:"a lot",untill:"until",becuase:"because",beacuse:"because",freind:"friend",tommorow:"tomorrow",togehter:"together",neccessary:"necessary",accross:"across",agressive:"aggressive",apparant:"apparent",begining:"beginning",calender:"calendar",comitted:"committed",concensus:"consensus",dependancy:"dependency",existense:"existence",foriegn:"foreign",gaurd:"guard",happend:"happened",immediatly:"immediately",independant:"independent",knowlege:"knowledge",liesure:"leisure",maintenence:"maintenance",occassion:"occasion",persistant:"persistent",priviledge:"privilege",questionaire:"questionnaire",recomend:"recommend",refered:"referred",relevent:"relevant",responsability:"responsibility",succesful:"successful",sucess:"success",threshhold:"threshold",wich:"which",micheal:"michael",autocorect:"autocorrect",dont:"don't",doesnt:"doesn't",isnt:"isn't",wasnt:"wasn't",wouldnt:"wouldn't",couldnt:"couldn't",shouldnt:"shouldn't",youre:"you're",theyre:"they're",thats:"that's"},ce=new Set(`opencode subq savant omer npm npx bun deno nodejs typescript javascript tsx jsx json jsonc yaml toml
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
  anthropic openai gemini claude gpt llama mistral subquadratic`.split(/\s+/).filter(Boolean)),Se=/[A-Za-z][A-Za-z'’-]*/g;function Te(t){const r=[],o=i=>{for(const p of t.matchAll(i)){const c=p.index??0;r.push([c,c+p[0].length])}};return o(/`[^`]*`/g),o(/(?:https?|ftp):\/\/\S+/g),o(/(?:^|\s)[~./][^\s]*/g),o(/\S*[/\\]\S*/g),o(/\S*[0-9_]\S*/g),o(/@\S+/g),o(/\b\w+\.\w+\b/g),r}function Ie(t,r,o){return o.some(([i,p])=>t<p&&r>i)}function le(t,r){return t.length>1&&t===t.toUpperCase()?r.toUpperCase():t[0]===t[0]?.toUpperCase()?r[0]?.toUpperCase()+r.slice(1):r}function De(t,r){const o=t.length+1,i=r.length+1,p=Array.from({length:o},(c,d)=>{const g=new Array(i).fill(0);return g[0]=d,g});for(let c=0;c<i;c++)p[0][c]=c;for(let c=1;c<o;c++)for(let d=1;d<i;d++){const g=t[c-1]===r[d-1]?0:1;p[c][d]=Math.min(p[c-1][d]+1,p[c][d-1]+1,p[c-1][d-1]+g),c>1&&d>1&&t[c-1]===r[d-2]&&t[c-2]===r[d-1]&&(p[c][d]=Math.min(p[c][d],p[c-2][d-2]+1))}return p[o-1][i-1]}function _e(t,r){const o=t.toLowerCase();let i,p=Number.POSITIVE_INFINITY;for(const d of r){if(!/^[A-Za-z']+$/.test(d))continue;const g=De(o,d.toLowerCase());g<p&&(i=d,p=g)}if(!i)return;const c=o.length>=7&&i.toLowerCase().slice(0,3)===o.slice(0,3)?2:1;return p<=c?i:void 0}function Ae(t,r){const o=Te(t),i=r.allow?new Set([...ce,...[...r.allow].map(y=>y.toLowerCase())]):ce,c=!r.mapOnly&&r.suggest&&/^[\x00-\x7F]*$/.test(t)?r.suggest(t):new Map,d=[];for(const y of t.matchAll(Se)){const b=y[0],w=y.index??0,D=w+b.length;if(Ie(w,D,o))continue;const L=b.toLowerCase().replace(/’/g,"'"),W=$e[L];if(W){d.push({start:w,end:D,text:le(b,W)});continue}if(i.has(L))continue;const z=/[A-Z]/.test(b);if(z&&!(w===0||/[.!?:;]\s*$/.test(t.slice(0,w)))||b.length<3)continue;const _=_e(b,c.get(w)??[]);_&&_.toLowerCase()!==L&&(z&&_[0].toLowerCase()!==b[0].toLowerCase()||d.push({start:w,end:D,text:le(b,_)}))}let g=t;for(const y of d.sort((b,w)=>w.start-b.start))g=g.slice(0,y.start)+y.text+g.slice(y.end);return g}function qe(t,r={}){if(!t||t.length>2e4)return t;let o=!1;return t.split(`
`).map(i=>/^\s*(?:```|~~~)/.test(i)?(o=!o,i):o?i:Ae(i,r)).join(`
`)}function Me(t,r){let o=0;const i=Math.min(t.length,r.length);for(;o<i&&t[o]===r[o];)o++;return r.slice(o).trimStart()}function K(t){if(!t)return;const r=t.indexOf("/");if(!(r<=0||r===t.length-1))return{providerID:t.slice(0,r),modelID:t.slice(r+1)}}function je(t){return`${t.providerID}/${t.modelID}${t.variant?`#${t.variant}`:""}`}function Ee(t){const r=new Set,o=[];for(const i of t){if(!i?.providerID||!i.modelID)continue;const p=je(i);r.has(p)||(r.add(p),o.push(i))}return o}const Le=Ce.Rpc.define({id:"writeassist.complete",methods:{complete:{input:{type:"object",properties:{mode:{type:"string",enum:["word","paragraph","prompt"]},text:{type:"string"},count:{type:"integer",minimum:1,maximum:6},hint:{type:"string"},models:{type:"array",items:{type:"object",properties:{providerID:{type:"string"},modelID:{type:"string"},variant:{type:"string"}},required:["providerID","modelID"]}},model:{type:"object",properties:{providerID:{type:"string"},modelID:{type:"string"},variant:{type:"string"}},required:["providerID","modelID"]}},required:["mode","text"]},output:{type:"object",properties:{suggestions:{type:"array",items:{type:"string"}},model:{type:"object",properties:{providerID:{type:"string"},modelID:{type:"string"},variant:{type:"string"}},required:["providerID","modelID"]}},required:["suggestions"]}}},events:{}});var ze=s.template("<div class=writeassist-notice>"),Ne=s.template("<span class=writeassist-muted>Thinking…"),Pe=s.template("<span class=writeassist-error>"),Oe=s.template("<span class=writeassist-muted>/"),Fe=s.template('<span class="writeassist-muted writeassist-model">via '),Re=s.template("<div class=writeassist-muted>Check `quickModel` / `smartModel` in the plugin options, or press Ctrl+. to retry."),We=s.template("<div class=writeassist-preview>"),Ze=s.template('<div class=writeassist-panel><div class=writeassist-head><span class=writeassist-badge> · </span><span class=writeassist-grow></span><span class="writeassist-keys writeassist-muted"><span><kbd>Tab</kbd><kbd>Shift+Tab</kbd> next</span><span><kbd>Enter</kbd> accept</span><span><kbd>Ctrl+.</kbd> retry</span><span><kbd>Alt+.</kbd><kbd>Alt+,</kbd> effort</span><span><kbd>Esc</kbd> close</span></span><button class=writeassist-button title="Previous suggestion (Shift+Tab)">‹</button><button class=writeassist-button title="Next suggestion (Tab)">›</button><button class=writeassist-button title="Regenerate (Ctrl+.)">↻</button><button class=writeassist-button title="Close (Esc)">×</button></div><div class=writeassist-cards>'),Ue=s.template("<button class=writeassist-card><span class=writeassist-index></span><span class=writeassist-text>");const de=[{name:"low",model:"quick",count:1},{name:"medium",model:"quick",count:3},{name:"high",model:"smart",count:5}];function Be(t){if(!Array.isArray(t)||t.length===0)return de;const r=[];for(const o of t){if(typeof o=="string"&&o.trim()){r.push({name:o.trim()});continue}if(!o||typeof o!="object")continue;const i=o,p=typeof i.name=="string"&&i.name.trim()?i.name.trim():`level ${r.length+1}`,c=typeof i.model=="string"&&i.model?i.model:void 0,d=typeof i.variant=="string"&&i.variant?i.variant:void 0,g=Number(i.count);r.push({name:p,model:c,variant:d,count:Number.isFinite(g)&&g>0?Math.min(6,Math.trunc(g)):void 0})}return r.length>0?r:de}const He={open:!1,mode:"word",auto:!1,loading:!1,suggestions:[],index:0,base:""},Ye=`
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
`,Je=J.Plugin.define({setup(t){const r=e=>t.options?.[e],o=r("autoWord")!==!1,i=Math.max(250,Number(r("autoWordDelay"))||900),p=Math.max(200,Number(r("refreshDelay"))||700),c=r("allow"),d=Array.isArray(c)?c.filter(e=>typeof e=="string"):[],g=r("lang"),y=typeof g=="string"?g:void 0,b=r("mapOnly")===!0,w=r("quickModel"),D=r("smartModel"),L=typeof w=="string"?w:void 0,W=typeof D=="string"?D:void 0,z=r("fallbackModels"),_=Array.isArray(z)?z.filter(e=>typeof e=="string"):[],T=Be(r("effortLevels")),Q=r("effort"),pe=(()=>{if(typeof Q=="string"){const n=T.findIndex(l=>l.name===Q);if(n>=0)return n}const e=Number(Q);return Number.isInteger(e)&&e>=0&&e<T.length?e:Math.min(1,T.length-1)})(),[a,A]=m.createSignal(He),[V,ue]=m.createSignal(pe),[G,X]=m.createSignal(),Z={};let U=0,q,N,P;const O=()=>t.screen.current()?.composer,F=()=>T[V()]??T[0];function ee(e){X(e),N&&clearTimeout(N),N=setTimeout(()=>X(void 0),1600)}function te(e,n){q&&clearTimeout(q),q=setTimeout(()=>{q=void 0,e()},n)}function M(){U++,A(e=>({...e,open:!1,loading:!1,error:void 0,suggestions:[]}))}function B(){const e=O()?.model();return e?{providerID:e.providerID,modelID:e.modelID,variant:e.variant}:void 0}function me(e){const n=Number(r("count"));return Number.isFinite(n)&&n>0?Math.min(6,Math.trunc(n)):typeof F().count=="number"?F().count:e==="paragraph"?2:3}function ge(e){const n=F(),l=n.model??(e==="prompt"?"smart":"quick"),u=l==="quick"?K(L)??B():l==="smart"?K(W)??B():K(l)??B();if(u)return n.variant?{...u,variant:n.variant}:u}function fe(e){return Ee([Z[e],ge(e),..._.map(n=>K(n)),B()])}async function I(e,n={}){const l=O();if(!l)return;const u=l.text();if(!u.trim())return;const h=n.auto===!0,C=h?1:me(e),$=fe(e),Y=++U;A({open:!0,mode:e,auto:h,loading:!0,suggestions:[],index:0,base:u});try{const v={mode:e,text:u,count:C,models:$,model:$[0]},k=await t.client.rpc(Le).complete(v);if(Y!==U)return;k?.model&&(Z[e]=k.model);const R=Array.isArray(k?.suggestions)?k.suggestions.filter(S=>typeof S=="string"&&S.trim().length>0):[];A(S=>({...S,loading:!1,suggestions:R,index:0,open:R.length>0,model:k?.model??S.model}))}catch(v){if(Y!==U)return;A(k=>({...k,loading:!1,error:v instanceof Error?v.message:String(v)}))}}function re(e=m.untrack(a).index){const l=m.untrack(a).suggestions[e];if(!l)return;const u=O();u&&(P=l,u.setText(l),u.focus(),M())}function he(e){A(n=>({...n,index:e}))}function H(e){A(n=>n.suggestions.length>0?{...n,index:(n.index+e+n.suggestions.length)%n.suggestions.length}:n)}function ne(){const e=m.untrack(a);!e.open&&!e.error||I(e.mode,{auto:e.auto})}function se(e){const n=Math.max(0,Math.min(T.length-1,V()+e));if(n===V()){ee(`Effort: ${F().name} (${e>0?"maximum":"minimum"})`);return}ue(n);for(const h of Object.keys(Z))delete Z[h];const l=T[n];ee(`Effort: ${l.name}${l.count?` · ${l.count} suggestions`:""}`);const u=m.untrack(a);u.open&&I(u.mode,{auto:u.auto})}function be(){if(typeof document>"u")return!0;const e=document.activeElement;if(!e)return!0;if(e instanceof HTMLTextAreaElement||e instanceof HTMLInputElement)return e.selectionStart===e.value.length&&e.selectionEnd===e.value.length;const n=window.getSelection();if(!n||n.rangeCount===0)return!0;if(!n.isCollapsed)return!1;const l=n.getRangeAt(0);if(!e.contains(l.endContainer))return!0;const u=document.createRange();return u.selectNodeContents(e),l.compareBoundaryPoints(Range.END_TO_END,u)===0}function we(){const e=O();if(!e?.focused())return!1;const n=e.text();if(!n||/\s$/.test(n)||!/[A-Za-z'’-]$/.test(n)||!be())return!1;const l=qe(n,{allow:d,lang:y,mapOnly:b});return l===n?!1:(P=l+" ",e.setText(l+" "),M(),!0)}const x=e=>t.add(J.Command,e);x(()=>({id:"autocorrect-space",title:"Autocorrect the last word on space",section:"prompt",bind:"space",editable:!0,hidden:!0,run:()=>we()?void 0:!1})),x(()=>({id:"complete-word",title:"Complete word",section:"prompt",bind:"ctrl+space",editable:!0,run:()=>{I("word")}})),x(()=>({id:"complete-paragraph",title:"Complete paragraph",section:"prompt",bind:"ctrl+shift+space",editable:!0,run:()=>{I("paragraph")}})),x(()=>({id:"complete-prompt",title:"Complete prompt",section:"prompt",bind:"ctrl+alt+space",editable:!0,run:()=>{I("prompt")}})),x(()=>({id:"next-suggestion",title:"Next completion",section:"prompt",bind:"tab",editable:!0,hidden:!0,enabled:a().open&&a().suggestions.length>0,run:()=>H(1)})),x(()=>({id:"previous-suggestion",title:"Previous completion",section:"prompt",bind:"shift+tab",editable:!0,hidden:!0,enabled:a().open&&a().suggestions.length>0,run:()=>H(-1)})),x(()=>({id:"accept-suggestion",title:"Accept completion",section:"prompt",bind:"enter",editable:!0,hidden:!0,enabled:a().open&&a().suggestions.length>0,run:()=>re()})),x(()=>({id:"dismiss-suggestion",title:"Dismiss completion",section:"prompt",bind:"escape",editable:!0,hidden:!0,enabled:a().open,run:()=>M()})),x(()=>({id:"regenerate-suggestion",title:"Regenerate completion",section:"prompt",bind:"ctrl+.",editable:!0,hidden:!0,enabled:a().open||a().error!==void 0,run:()=>ne()})),x(()=>({id:"increase-effort",title:"Increase completion effort",section:"prompt",bind:"alt+.",editable:!0,run:()=>se(1)})),x(()=>({id:"decrease-effort",title:"Decrease completion effort",section:"prompt",bind:"alt+,",editable:!0,run:()=>se(-1)}));function xe(){return m.createEffect(m.on(()=>t.screen.current()?.composer.text()??"",e=>{if(P!==void 0&&e===P){P=void 0;return}const n=m.untrack(a);if(!e){n.open&&M();return}const l=O();if(l){if(/[\s`]$/.test(e)){n.open&&n.auto&&M();return}if(n.open){if(n.error!==void 0)return;te(()=>{const u=m.untrack(a);u.open&&u.base!==e&&I(u.mode,{auto:u.auto})},p);return}o&&l.focused()&&(e.length<2||!/[A-Za-z'’-]$/.test(e)||te(()=>{m.untrack(a).open||I("word",{auto:!0})},i))}},{defer:!0})),m.onCleanup(()=>{q&&clearTimeout(q),N&&clearTimeout(N)}),[s.createComponent(m.Show,{get when(){return G()},get children(){var e=ze();return s.insert(e,G),e}}),s.createComponent(ve,{})]}function ve(){const e=()=>a().suggestions[a().index],n=()=>a().mode==="word"?"Word":a().mode==="paragraph"?"Paragraph":"Prompt",l=()=>{const h=a().model;return h?`${h.providerID}/${h.modelID}`:""},u=h=>a().mode!=="word"?h:Me(a().base,h)||h;return s.createComponent(m.Show,{get when(){return a().open||a().error!==void 0},get children(){var h=Ze(),C=h.firstChild,$=C.firstChild,Y=$.firstChild,v=$.nextSibling,k=v.nextSibling,R=k.nextSibling,S=R.nextSibling,oe=S.nextSibling,ye=oe.nextSibling,ie=C.nextSibling;return s.insert($,n,Y),s.insert($,()=>F().name,null),s.insert($,()=>a().auto?" · auto":"",null),s.insert(C,s.createComponent(m.Show,{get when(){return a().loading},get children(){return Ne()}}),v),s.insert(C,s.createComponent(m.Show,{get when(){return a().error!==void 0},get children(){var f=Pe();return s.insert(f,()=>a().error),s.effect(()=>s.setAttribute(f,"title",a().error)),f}}),v),s.insert(C,s.createComponent(m.Show,{get when(){return s.memo(()=>!a().loading&&a().error===void 0)()&&a().suggestions.length>0},get children(){var f=Oe(),j=f.firstChild;return s.insert(f,()=>a().index+1,j),s.insert(f,()=>a().suggestions.length,null),f}}),v),s.insert(C,s.createComponent(m.Show,{get when(){return a().model!==void 0},get children(){var f=Fe();return f.firstChild,s.insert(f,l,null),s.effect(()=>s.setAttribute(f,"title",l())),f}}),v),R.$$click=()=>H(-1),S.$$click=()=>H(1),oe.$$click=()=>ne(),ye.$$click=()=>M(),s.insert(h,s.createComponent(m.Show,{get when(){return s.memo(()=>a().error!==void 0)()&&a().suggestions.length===0},get children(){return Re()}}),ie),s.insert(ie,s.createComponent(m.For,{get each(){return a().suggestions},children:(f,j)=>(()=>{var E=Ue(),ae=E.firstChild,ke=ae.nextSibling;return E.addEventListener("mouseenter",()=>he(j())),E.$$click=()=>re(j()),s.setAttribute(E,"title",f),s.insert(ae,()=>j()+1),s.insert(ke,()=>u(f)),s.effect(()=>E.classList.toggle("writeassist-card-active",j()===a().index)),E})()})),s.insert(h,s.createComponent(m.Show,{get when(){return e()},get children(){var f=We();return s.insert(f,e),f}}),null),h}})}t.add(J.Style,Ye),t.add(J.Slot,{at:"window.bottom",render:()=>s.createComponent(xe,{})})}});s.delegateEvents(["click"]);exports.default=Je;
