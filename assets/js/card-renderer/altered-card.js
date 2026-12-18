"use strict";(()=>{var fe={zoom:100,x:50,y:50,flipX:!1};var Cr=fe;function yr(e,t){let r=(e??[]).filter(o=>o&&o.rarityReference==="C");if(r.length===0)return null;let n=t?.setReference??"";if(n){let o=r.find(a=>a.setReference===n&&a.productReference==="B"&&!a.reprintOf)??r.find(a=>a.setReference===n);if(o)return o}return r.find(o=>o.productReference==="B"&&!o.reprintOf)??r[0]??null}function _r(e,t,r,n){let o=e?.family??{},a=e?.print,i=(t?.cardTypes??[]).find(l=>l.reference===o.cardTypeReference),s=new Map((t?.cardSubTypes??[]).map(l=>[l.reference,l])),c=e?.artist?.nickName??"";return{reference:a?.reference??"",name:o.name??{},faction:{code:a?.factionReference??""},cardType:{reference:o.cardTypeReference??"",...i?.name?{name:i.name}:{}},cardSubTypes:(o.subTypes??[]).map(l=>{let f=s.get(l);return f?.name?{reference:l,name:f.name}:{reference:l}}),cardRarity:{reference:a?.rarityReference??"C"},mainCost:a?.mainCost??null,recallCost:a?.recallCost??null,forestPower:a?.forestPower??null,mountainPower:a?.mountainPower??null,oceanPower:a?.oceanPower??null,reserve:a?.reserve??null,permanent:a?.permanent??null,mainEffect:e?.mainEffect??{},echoEffect:e?.echoEffect??{},flavorText:o.flavorText??{},collectorNumberFormatted:a?.collectorNumberFormatted??null,artists:c?[{name:c}]:[],hasCommunityImages:a?.hasCommunityImages,imageVersion:a?.imageVersion,artConfig:n??a?.artConfig??null,set:r?{reference:r.reference,name:r.name,hasLogo:r.hasLogo,logoVersion:r.logoVersion,logoExtension:r.logoExtension??void 0}:{reference:a?.setReference??""}}}var ut="https://cdn.alteredcore.org",jn=["en","fr","es","de","it"],Er=new Set(["CORE","COREKS","ALIZE","BISE","CYCLONE","EOLE"]),Gn=/(?:^|\/)(?:illustrations|cards\/assets)\/([A-Z0-9]+)\/[^/?#]+\.webp(?:[?#]|$)/i;function dt(e){return!!(e&&Er.has(e.trim().toUpperCase()))}function $e(e){if(!e||/^data:|^blob:/i.test(e)||/\/community\//i.test(e))return!1;let t=Gn.exec(e);return t?Er.has(t[1].toUpperCase()):!1}var Qn={en:"en_US",fr:"fr_FR",es:"es_ES",de:"de_DE",it:"it_IT"};function oe(e){let t=(e??"en").trim().toLowerCase().slice(0,2);return jn.includes(t)?t:"en"}function q(e,t="en"){if(e==null)return"";if(typeof e=="string")return e;let r=oe(t),n=Qn[r];return e[r]||e[n]||e.en||e.en_US||Object.values(e).find(o=>typeof o=="string"&&o.length>0)||""}var Rr=/^((?:ALT|FAN)_([A-Z0-9]+)_[A-Z]+_[A-Z]{2}_\d+)_U(?:_\d+)?$/i;function ue(e){return e.trim().split("_")[1]??""}function Tr(e){return e.trim().split("_")[3]??""}function mt(e){return e.trim().toUpperCase().startsWith("FAN_")}function Zn(e){return Rr.test(e.trim())}function Jn(e){return Rr.exec(e.trim())?.[1]??null}function eo(e){return e.trim().replace(/_U_\d+$/i,"_U")}function Ar(e){switch(/_([CRUE])\d*(?:_\d+)?$/i.exec(e.trim())?.[1]?.toUpperCase()){case"R":return"RARE";case"U":return"UNIQUE";case"E":return"EXALTED";default:return"COMMON"}}function Xt(e,t){let r=typeof t=="number"&&Number.isFinite(t)&&t>0?Math.floor(t):0;return r>0?`${e}?v=${r}`:e}function Br(e){return(e?.trim()||ut).replace(/\/+$/,"")}function qt(e={}){return(e.communityCdnUrl?.trim()||e.cdnUrl?.trim()||ut).replace(/\/+$/,"")}function _e(e){let t=e.trim();return!t||t==="."||t===".."?null:encodeURIComponent(t)}function zt(e,t={}){let r=e.trim().toUpperCase(),n=_e(oe(t.locale)),o=_e(ue(r)),a=_e(r);if(!n||!o||!a)return"";if(mt(r)||t.hasCommunityImages){let s=qt(t);return Xt(`${s}/community/cards/${n}/${o}/${a}.webp`,t.imageVersion)}return`${Br(t.cdnUrl)}/cards/${n}/${o}/${a}.webp`}function pt(e,t="T1",r={}){let n=(e.reference??"").trim(),o=(e.set?.reference||ue(n)).trim(),a=mt(n),i=a||(r.hasCommunityImages??e.hasCommunityImages??!1),s=r.imageVersion??e.imageVersion??0,c=qt(r),l=Br(r.cdnUrl),f=[];if(i&&n&&o){let u=eo(n).toUpperCase(),b=_e(o.toUpperCase()),x=_e(u);b&&x&&f.push(Xt(`${c}/community/cards/assets/${b}/${x}.webp`,s))}if(!a){if(Zn(n)){let u=Jn(n);if(u&&o){let b=u.toUpperCase(),x=o.toUpperCase();f.push(`${l}/illustrations/${x}/${b}_U_FRAMELESS_${t}.webp`),x==="COREKS"&&f.push(`${l}/illustrations/CORE/${b.replace("_COREKS_","_CORE_")}_U_FRAMELESS_${t}.webp`),t!=="T1"&&f.push(`${l}/illustrations/${x}/${b}_U_FRAMELESS_T1.webp`),f.push(`${l}/cards/assets/${x}/${b}_U.webp`)}}else if(n&&o){let u=n.toUpperCase(),b=o.toUpperCase(),x=u.split("_"),E=x.length>=6?`${x.slice(0,5).join("_")}_${x[5].charAt(0)}`:u;if(f.push(`${l}/illustrations/${b}/${E}_FRAMELESS_${t}.webp`),b==="COREKS"){let C=E.replace("_COREKS_","_CORE_");f.push(`${l}/illustrations/CORE/${C}_FRAMELESS_${t}.webp`)}if(t!=="T1"&&(f.push(`${l}/illustrations/${b}/${E}_FRAMELESS_T1.webp`),b==="COREKS")){let C=E.replace("_COREKS_","_CORE_");f.push(`${l}/illustrations/CORE/${C}_FRAMELESS_T1.webp`)}f.push(`${l}/cards/assets/${b}/${u}.webp`)}}if(Array.isArray(e.assets))for(let u of e.assets)typeof u=="string"&&u.length>0&&!f.includes(u)&&f.push(u);let d=q(e.imagePath,r.locale);return d&&!f.includes(d)&&f.push(d),[...new Set(f)]}function ht(e,t={}){let r=e?.reference?.trim().toUpperCase(),n=t.setHasLogo??e?.hasLogo??!1;if(!r||!n)return null;let o=_e(r);if(!o)return null;let i=(t.setLogoExtension?.trim()||e?.logoExtension?.trim()||"svg").replace(/^\./,"").toLowerCase()||"svg",s=t.setLogoVersion??e?.logoVersion??0,c=qt(t);return Xt(`${c}/community/assets/logos/${o}.${i}`,s)}var to={R:{glyph:"\uE024",scale:1,title:"Reserve"},J:{glyph:"\uE026",scale:.88,title:"Play"},H:{glyph:"\uE023",scale:.96,title:"Hand"},T:{glyph:"\uE027",scale:.98,title:"Exhaust"},D:{glyph:"\uE029",scale:1.12,title:"Discard from Reserve"},O:{glyph:"\uE02D",scale:.96,title:"Ocean"},M:{glyph:"\uE025",scale:.96,title:"Mountain"},V:{glyph:"\uE037",scale:.96,title:"Forest"},I:{glyph:"\uE02F",scale:.86,title:"Initiative"}},Lr="\uE02E",Fr={0:"\uE022",1:"\uE01B",2:"\uE01A",3:"\uE019",4:"\uE020",5:"\uE01C",6:"\uE01E",7:"\uE01D",8:"\uE01F",9:"\uE021",X:"\uE02C"},ro=.87,no=/\[\[(.*?)\]\]|\[\]|\[(.*?)\]|\{([A-Za-z0-9])\}|[()#]/g,oo=65,ao=55,so=/^\s*#?\[{1,2}(?:Completed|Accomplie|Completada|Vollbracht|Eseguita)\]{1,2}/i;function Vt(e){return e.replace(/#/g,"").replace(/\{[A-Za-z0-9]\}/g,"X").replace(/\[\]/g,"").replace(/\r?\n| {2,}/g," ").trim().length}function ve(e){if(!e?.trim())return{main:"",completed:""};let t=e.split(/  |\r?\n/),r=t.findIndex(n=>so.test(n));return r===-1?{main:e,completed:""}:{main:t.slice(0,r).join(`
`).trim(),completed:t.slice(r).join(`
`).trim()}}function Ee(e){return e?.trim()?e.split(/  |\r?\n/).map(co).filter(t=>t.some(r=>r.kind!=="text"||r.text.trim().length>0)):[]}function io(e){let t=new Map,r=0,n=-1;for(let o=0;o<e.length;o++){let a=e[o];if(a==="(")r===0&&(n=o),r++;else if(a===")"&&r>0&&(r--,r===0&&n!==-1)){let i=e.slice(n+1,o).replace(/#/g,"").replace(/\[\]/g," ").replace(/\[|\]/g,"").replace(/\{[A-Za-z0-9]\}/g,"X").trim();(/\s/.test(i)||i.length>=12)&&t.set(n,o),n=-1}}return t}function co(e){let t=[],r=io(e),n=0,o=-1,a=!1,i=(c,l={})=>{if(!c)return;let f=o!==-1,d={...l,...n>0||f?{italic:!0}:{},...f?{reminder:!0}:{},...a?{gold:!0}:{}},u=t[t.length-1];u?.kind==="text"&&lo(u,d)?u.text+=c:t.push({kind:"text",text:c,...d})},s=0;for(let c of e.matchAll(no)){let l=c.index??0;i(e.slice(s,l)),s=l+c[0].length;let[f,d,u,b]=c,x=o!==-1;if(d!==void 0)i(d,{bold:!0,underline:!0});else if(f==="[]")i(" ");else if(u!==void 0)i(u,{bold:!0});else if(f==="#")a?a=!1:e.indexOf("#",s)!==-1?a=!0:i("#");else if(b!==void 0){let E=b.toUpperCase(),C=to[E];C?t.push({kind:"icon",...C,...a?{gold:!0}:{},...x?{reminder:!0}:{}}):Fr[E]?t.push({kind:"number",glyph:Fr[E],text:E,...a?{gold:!0}:{},...x?{reminder:!0}:{}}):i(b,{bold:!0})}else if(f==="("){let E=r.get(l);E!==void 0?(o=E,n++,i("(")):(i("("),n++)}else o===l?(i(")"),n=Math.max(0,n-1),o=-1):(n=Math.max(0,n-1),i(")"))}return i(e.slice(s)),t}function lo(e,t){return!!e.bold==!!t.bold&&!!e.italic==!!t.italic&&!!e.underline==!!t.underline&&!!e.gold==!!t.gold&&!!e.reminder==!!t.reminder}var fo={"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"};function Ie(e){return e.replace(/[&<>"']/g,t=>fo[t])}function gt(e){return e.map(t=>`<span class="ac-card-line">${t.map(uo).join("")}</span>`).join("")}function uo(e){if(e.kind==="icon"){let r=Ie(e.title),n=["glyph",e.reminder&&"rem",e.gold&&"gold"].filter(Boolean).join(" "),o=e.reminder?+(e.scale*ro).toFixed(3):e.scale;return`<span class="${n}" role="img" style="font-size:${o}em" aria-label="${r}" title="${r}">${Ie(e.glyph)}</span>`}if(e.kind==="number")return`<span class="${["num",e.reminder&&"rem",e.gold&&"gold"].filter(Boolean).join(" ")}" role="img" aria-label="${Ie(e.text)}">${Ie(e.glyph)}</span>`;let t=[e.bold&&"b",e.italic&&"i",e.reminder&&"rem",e.underline&&"u",e.gold&&"gold"].filter(Boolean).join(" ");return`<span${t?` class="${t}"`:""}>${Ie(e.text)}</span>`}function Wt(e){return e.reduce((r,n)=>r+n.reduce((o,a)=>o+(a.kind==="text"?a.text.length:1),0),0)+Math.max(0,e.length-1)}function Oe(e,t="en"){return e?(Array.isArray(e)?e:[e]).map(n=>q(n,t)).filter(Boolean).join("  "):""}function Kt(e,t,r){return r.reduce((n,[o,a])=>e>=o?a:n,t)}function Sr(e,t=1,r=31,n=!1){if(n){let i=e+Math.max(0,t-1)*32,s=Kt(i,28,[[75,25],[105,22],[135,20],[175,18],[220,16]]);return Math.min(r,s)}let o=e+Math.max(0,t-3)*oo,a=Kt(o,31,[[180,28],[250,25],[330,22],[420,19],[520,17],[640,15]]);return Math.min(r,a)}function Mr(e,t=1){let r=e+Math.max(0,t-2)*ao;return Kt(r,25,[[120,22],[180,19],[250,16],[330,14]])}var U=744,z=1039,kr=["AX","BR","LY","MU","OR","YZ","NE"],vr=/_(?:OR_85|BR_105|AX_130)_C(?:_\d+)?$/i,mo=4,Nr={axiom:"AX",ax:"AX",bravos:"BR",br:"BR",lyra:"LY",ly:"LY",muna:"MU",mu:"MU",ordis:"OR",or:"OR",yzmir:"YZ",yz:"YZ","no faction":"NE",neutral:"NE",neutre:"NE",ne:"NE"},po={AX:"Axiom",BR:"Bravos",LY:"Lyra",MU:"Muna",OR:"Ordis",YZ:"Yzmir",NE:""},Or=new Set(["ALIZE","BISE","CORE","COREKS","CYCLONE","DUSTER","EOLE","FUGUE"]),Pr={landmark:{en:"(Play me in your Landmarks. I can't gain Fleeting.)",fr:"(Jouez-moi dans vos Rep\xE8res. Je ne peux pas gagner Fugace.)",es:"(Ju\xE9game en tus hitos. No puedo ganar Fugacidad.)",de:"(Spiele mich in deinen Wahrzeichen-Bereich. Ich kann nicht Verg\xE4nglich erhalten.)",it:"(Giocami nei tuoi Fulcri. Non posso ottenere Fugace.)"},expedition:{en:"(Play me in one of your Expeditions. If my Expedition moves forward, I go to Reserve at Rest.)",fr:"(Jouez-moi dans l'une de vos Exp\xE9ditions. Si mon Exp\xE9dition avance, je vais en R\xE9serve au Repos.)",es:"(Ju\xE9game en una de tus expediciones. Si mi expedici\xF3n avanza, voy a la reserva agotado.)",de:"(Spiele mich in eine deiner Expeditionen. Wenn meine Expedition vorr\xFCckt, gehe ich ersch\xF6pft in die Reserve.)",it:"(Giocami in una delle tue spedizioni. Se la mia spedizione avanza, vado nella Riserva esaurito.)"},feat:{en:"(Play me in your Landmarks. I can't gain Fleeting. Complete me to unlock my last effect.)",fr:"(Jouez-moi dans vos Rep\xE8res. Je ne peux pas gagner Fugace. Accomplissez-moi pour d\xE9bloquer mon dernier effet.)",es:"(Ju\xE9game en tus hitos. No puedo ganar Fugacidad. Compl\xE9tame para desbloquear mi \xFAltimo efecto.)",de:"(Spiele mich in deinen Wahrzeichen-Bereich. Ich kann nicht Verg\xE4nglich erhalten. Vollbringe mich, um meinen letzten Effekt freizuschalten.)",it:"(Giocami nei tuoi Fulcri. Non posso ottenere Fugace. Eseguimi per sbloccare il mio ultimo effetto.)"},token_landmark:{en:"(I'm created in Landmarks by other cards. If I would go anywhere else, remove me from the game.)",fr:"(Je suis cr\xE9\xE9 dans les Rep\xE8res par d'autres cartes. Si je vais dans une autre zone, retirez-moi du jeu.)",es:"(Soy creado en los hitos por otras cartas. Si fuera a ir a cualquier otra zona, ret\xEDrame del juego.)",de:"(Ich werde von anderen Karten im Wahrzeichen-Bereich erschaffen. Falls ich woanders hingehen w\xFCrde, entferne mich aus dem Spiel.)",it:"(Vengo creato nei Fulcri da altre carte. Se dovessi andare altrove, rimuovimi dal gioco.)"}};function Dr(e,t){return Pr[e][t]??Pr[e].en}var $r={en:{reserve:"RESERVE",landmarks:"LANDMARKS"},fr:{reserve:"R\xC9SERVE",landmarks:"REP\xC8RES"},es:{reserve:"RESERVA",landmarks:"HITOS"},de:{reserve:"RESERVE",landmarks:"WAHRZEICHEN"},it:{reserve:"RISERVA",landmarks:"FULCRI"}};function Ur(e){return $r[e]??$r.en}function xt(e){let t=e.faction?.code?.trim().toUpperCase();if(t&&kr.includes(t))return t;let r=e.faction?.name?.trim().toLowerCase();if(r&&Nr[r])return Nr[r];let n=Tr(e.reference??"").toUpperCase();return kr.includes(n)?n:"AX"}function be(e){let t=(e.cardRarity?.reference??e.rarity?.reference??Ar(e.reference??"")).trim().toUpperCase();return t==="RARE"||t==="R"||t==="R1"||t==="R2"?"RARE":t==="EXALTED"||t==="E"?"EXALTED":t==="UNIQUE"||t==="U"?"UNIQUE":"COMMON"}function Re(e){return(e.cardType?.reference??"").trim().toUpperCase()}function Hr(e,t){let r=t.toUpperCase();return(e.cardSubTypes??[]).some(n=>(n.reference??"").trim().toUpperCase()===r)}function ho(e){return/_R2(?:_|$)/i.test(e.trim())}function Yr(e){let t=Re(e);return(t==="PERMANENT"||t==="LANDMARK_PERMANENT")&&Hr(e,"FEAT")}function jt(e){let t=Re(e);return t==="EXPEDITION_PERMANENT"||(t==="PERMANENT"||t==="LANDMARK_PERMANENT")&&Hr(e,"EXPEDITION")}function Ir(e){let t=Re(e);return!jt(e)&&!Yr(e)&&(t==="PERMANENT"||t==="LANDMARK_PERMANENT")}function go(e){return Re(e)==="TOKEN"&&typeof e.recallCost=="number"&&Number.isFinite(e.recallCost)&&e.recallCost>0}function De(e,t="en"){let r=e.forge?.frameType;if(r&&r in Ue)return r;let n=Re(e),o=xt(e),a=be(e),i=q(e.mainEffect,t),s=Vt(i),c=Ee(i).length,l=Oe(e.echoEffect,t).trim().length>0,f=s>=200||c>=mo,d=l?f?2:1:f?4:3,u=s>=155||c>=3,b=l?u?2:1:u?4:3;if(n==="HERO")return"hero_c_1";if(n==="TOKEN_LANDMARK_PERMANENT")return o==="NE"?"tok_ne_perm":"tok_perm";if(n==="TOKEN_MANA")return"tok_mana";if(n==="TOKEN"){if(go(e))return s>=70||c>=2?"tok_recall_2":"tok_recall_1";let E=s>=100||c>=3;return o==="NE"?E?"tok_ne_2":"tok_ne_1":E?"tok_c_2":"tok_c_1"}if(a==="UNIQUE")return`char_u_${d}`;if(Yr(e)){let E=ve(i),C=Vt(E.main),B=Ee(E.main).length,M=C>=135||B>=3?2:1;return a==="EXALTED"?`feat_e_${M}`:a==="RARE"?ho(e.reference??"")?`feat_r_oof_${M}`:`feat_r_${M}`:`feat_c_${M}`}if(a==="EXALTED")return Ir(e)?o==="AX"||o==="OR"?`perm_e_${b}`:`perm_r_${b}`:jt(e)?`expperm_r_${b}`:n==="SPELL"?`spell_e_${d}`:`char_e_${d}`;let x=a==="RARE"?"r":"c";return jt(e)?`expperm_${x}_${b}`:Ir(e)?`perm_${x}_${b}`:n==="SPELL"?`spell_${x}_${d}`:`char_${x}_${d}`}function bt(e){return e.endsWith("_2")?"T2":e.endsWith("_3")?"T3":e.endsWith("_4")?"T4":"T1"}var Ue={char_c_1:{category:"character",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},char_c_2:{category:"character",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:53.6,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},char_c_3:{category:"character",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},char_c_4:{category:"character",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.3,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},char_r_1:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},char_r_2:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:53.6,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},char_r_3:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},char_r_4:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.3,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},char_u_1:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.1,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},char_u_2:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:53,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},char_u_3:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.5,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},char_u_4:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:62.7,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},char_e_1:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:7,boxTop:61.4,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},char_e_2:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:7,boxTop:53.8,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},char_e_3:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:7,boxTop:69.1,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},char_e_4:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:7,boxTop:61.6,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},perm_c_1:{category:"landpermanent",blackBleed:!0,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:68.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},perm_c_2:{category:"landpermanent",blackBleed:!0,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:61.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},perm_c_3:{category:"landpermanent",blackBleed:!0,cardNameY:58.4,cardTypeY:62.4,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},perm_c_4:{category:"landpermanent",blackBleed:!0,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27},perm_r_1:{category:"landpermanent",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:68.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},perm_r_2:{category:"landpermanent",blackBleed:!1,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:61.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},perm_r_3:{category:"landpermanent",blackBleed:!1,cardNameY:58.4,cardTypeY:62.4,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},perm_r_4:{category:"landpermanent",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27},perm_e_1:{category:"landpermanent",blackBleed:!1,cardNameY:58.4,cardTypeY:62.4,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.7,permanentTextColor:"#FFFFFF",permanentReminderKind:"landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,bakedFugueLogo:!0,maxEffectPx:27,compactNarrow:!0},perm_e_2:{category:"landpermanent",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#FFFFFF",permanentReminderKind:"landmark",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,bakedFugueLogo:!0,maxEffectPx:27},perm_e_3:{category:"landpermanent",blackBleed:!1,cardNameY:58.4,cardTypeY:62.4,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.7,permanentTextColor:"#FFFFFF",permanentReminderKind:"landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,bakedFugueLogo:!0,maxEffectPx:27,compactNarrow:!0},perm_e_4:{category:"landpermanent",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#FFFFFF",permanentReminderKind:"landmark",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,bakedFugueLogo:!0,maxEffectPx:27},expperm_c_1:{category:"exppermanent",blackBleed:!0,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:68.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},expperm_c_2:{category:"exppermanent",blackBleed:!0,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:61.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},expperm_c_3:{category:"exppermanent",blackBleed:!0,cardNameY:58.4,cardTypeY:62.4,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},expperm_c_4:{category:"exppermanent",blackBleed:!0,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27},expperm_r_1:{category:"exppermanent",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:68.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},expperm_r_2:{category:"exppermanent",blackBleed:!1,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:61.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},expperm_r_3:{category:"exppermanent",blackBleed:!1,cardNameY:58.4,cardTypeY:62.4,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},expperm_r_4:{category:"exppermanent",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27},feat_c_1:{category:"feat",blackBleed:!0,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:68.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_c_2:{category:"feat",blackBleed:!0,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:61.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_r_1:{category:"feat",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:68.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_r_2:{category:"feat",blackBleed:!1,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:61.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_r_oof_1:{category:"feat",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:68.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_r_oof_2:{category:"feat",blackBleed:!1,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:61.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_e_1:{category:"feat",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#FFFFFF",permanentReminderKind:"feat",effectsX:8,boxTop:68.9,boxBottom:81.7,effectsColor:"#FFFFFF",hasEchoBox:!0,maxEffectPx:27},feat_e_2:{category:"feat",blackBleed:!1,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#FFFFFF",permanentReminderKind:"feat",effectsX:8,boxTop:61.9,boxBottom:81.7,effectsColor:"#FFFFFF",hasEchoBox:!0,maxEffectPx:27},spell_c_1:{category:"spell",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},spell_c_2:{category:"spell",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:53.6,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},spell_c_3:{category:"spell",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},spell_c_4:{category:"spell",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},spell_r_1:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},spell_r_2:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:53.6,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},spell_r_3:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},spell_r_4:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},spell_e_1:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0,exaltedSpellPanel:!0},spell_e_2:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:53.6,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0,exaltedSpellPanel:!0},spell_e_3:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,exaltedSpellPanel:!0},spell_e_4:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.3,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,exaltedSpellPanel:!0},hero_c_1:{category:"hero",blackBleed:!1,cardNameY:9.15,cardTypeY:13.45,showMainCost:!1,showRecallCost:!1,showBiomes:!1,showHeroStats:!0,effectsX:8,boxTop:68.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},tok_c_1:{category:"token",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!1,showRecallCost:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:80.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},tok_c_2:{category:"token",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!1,showRecallCost:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},tok_recall_1:{category:"token",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!1,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:80.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},tok_recall_2:{category:"token",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!1,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},tok_perm:{category:"token",blackBleed:!0,cardNameY:58.4,cardTypeY:62.4,showMainCost:!1,showRecallCost:!1,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"token_landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},tok_ne_1:{category:"token",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!1,showRecallCost:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:80.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},tok_ne_2:{category:"token",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!1,showRecallCost:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},tok_mana:{category:"token",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!1,showRecallCost:!1,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:80.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},tok_ne_perm:{category:"token",blackBleed:!0,cardNameY:58.4,cardTypeY:62.4,showMainCost:!1,showRecallCost:!1,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"token_landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0}};function Xr(e,t){if(t==="tok_mana")return"frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_MANA.png";if(e==="NE"){if(t==="tok_ne_perm"||t==="tok_perm")return"frames/OFFICIAL/NE/ALT_NE_FRAME_TOKEN-PERMANENT.png";if(t==="tok_ne_2"||t==="tok_c_2")return"frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_T3.png";if(t.startsWith("tok_"))return"frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_T0.png";e="AX"}let r=e,n=t.slice(-1);return t.startsWith("char_c_")?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_CHARACTER_T${n}.png`:t.startsWith("char_r_")?`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_CHARACTER_T${n}.png`:t.startsWith("char_u_")?`frames/OFFICIAL/${r}/ALT_${r}_U_FRAME_CHARACTER_T${n}.png`:t.startsWith("char_e_")?`frames/OFFICIAL/${r}/ALT_${r}_E_FRAME_EXALTED_CHARACTER_T${n}.png`:t.startsWith("perm_c_")?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_PERMANENT_T${n}.png`:t.startsWith("perm_r_")?`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_PERMANENT_T${n}.png`:t.startsWith("perm_e_")?r==="AX"||r==="OR"?`frames/OFFICIAL/${r}/ALT_${r}_E_FRAME_EXALTED_PERMANENT_T${n}.png`:`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_PERMANENT_T${n}.png`:t.startsWith("expperm_c_")?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_PERMANENT_T${n}.png`:t.startsWith("expperm_r_")?`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_PERMANENT_T${n}.png`:t==="feat_c_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_C_T1.png`:t==="feat_c_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_C_T2.png`:t==="feat_r_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_R_T1.png`:t==="feat_r_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_R_T2.png`:t==="feat_r_oof_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_R_F${r}_T1.png`:t==="feat_r_oof_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_R_F${r}_T2.png`:t==="feat_e_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_E_T1.png`:t==="feat_e_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_E_T2.png`:t.startsWith("spell_c_")?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_SPELL_T${n}.png`:t.startsWith("spell_r_")?`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_SPELL_T${n}.png`:t.startsWith("spell_e_")?`frames/OFFICIAL/${r}/ALT_${r}_E_FRAME_SPELL_FULL.png`:t==="hero_c_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_HERO.png`:t==="tok_c_1"||t==="tok_ne_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_TOKEN_T0.png`:t==="tok_c_2"||t==="tok_ne_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_TOKEN_T3.png`:t==="tok_recall_1"?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_TOKEN_RECALL_T0.png`:t==="tok_recall_2"?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_TOKEN_RECALL_T3.png`:t==="tok_perm"||t==="tok_ne_perm"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_TOKEN-PERMANENT.png`:`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_CHARACTER_T1.png`}function qr(e){let t=e.filter(a=>a>0),r=Math.max(...e),n=t.length?Math.min(...t):null,o=e.every(a=>a>0);return e.map(a=>a===0?"zero":a===r&&e.filter(i=>i===r).length===1&&t.length>=2?"best":a===n&&t.filter(i=>i===n).length===1&&o?"small":"normal")}var zr={zero:"ZERO",small:"SMALL",normal:"MID",best:"BIG"},wt=[{key:"forest",file:"FOREST",row:"f",label:"Forest"},{key:"mountain",file:"MOUNTAIN",row:"m",label:"Mountain"},{key:"ocean",file:"OCEAN",row:"o",label:"Ocean"}];function Kr(e,t){let r=e.collectorNumberFormatedId??e.collectorNumberFormatted;if(r){let s=t?.trim().toUpperCase().slice(0,2);return s&&/^(EN|FR|ES|DE|IT)$/.test(s)&&/-(?:EN|FR|ES|DE|IT)$/i.test(r)?r.replace(/-(?:EN|FR|ES|DE|IT)$/i,`-${s}`):r}let n=e.reference??"",o=n.split("_"),a=o.length>=6?o.slice(3).join("-"):n,i=e.set?.code??"";return i?`${i}-${a}`:a}function Vr(e,t="en"){let r=q(e.cardType?.name,t),n=(e.cardSubTypes??[]).map(o=>q(o.name,t)).filter(Boolean).join(", ");if(n)return`${r} - ${n}`;if(Re(e)==="HERO"&&r){let o=e.faction?.name?.trim()||po[xt(e)];if(o&&!r.toLowerCase().includes(o.toLowerCase())){let a=t.trim().toLowerCase().slice(0,2);return a==="en"?`${o} ${r}`:a==="de"?`${o}-${r}`:`${r} ${o}`}}return r}function Wr(e){if(e.artists?.length){let t=e.artists.map(r=>r.name||r.nickName||"").filter(Boolean);if(t.length)return t.join(" - ")}return typeof e.artist=="string"?e.artist:e.artist&&typeof e.artist=="object"?e.artist.name??e.artist.nickName??"":""}var Te=function(e,t){let o=e,a=He[t],i=null,s=0,c=null,l=[],f={},d=function(p,w){s=o*4+17,i=(function(m){let g=new Array(m);for(let h=0;h<m;h+=1){g[h]=new Array(m);for(let _=0;_<m;_+=1)g[h][_]=null}return g})(s),u(0,0),u(s-7,0),u(0,s-7),E(),x(),B(p,w),o>=7&&C(p),c==null&&(c=k(o,a,l)),M(c,w)},u=function(p,w){for(let m=-1;m<=7;m+=1)if(!(p+m<=-1||s<=p+m))for(let g=-1;g<=7;g+=1)w+g<=-1||s<=w+g||(0<=m&&m<=6&&(g==0||g==6)||0<=g&&g<=6&&(m==0||m==6)||2<=m&&m<=4&&2<=g&&g<=4?i[p+m][w+g]=!0:i[p+m][w+g]=!1)},b=function(){let p=0,w=0;for(let m=0;m<8;m+=1){d(!0,m);let g=me.getLostPoint(f);(m==0||p>g)&&(p=g,w=m)}return w},x=function(){for(let p=8;p<s-8;p+=1)i[p][6]==null&&(i[p][6]=p%2==0);for(let p=8;p<s-8;p+=1)i[6][p]==null&&(i[6][p]=p%2==0)},E=function(){let p=me.getPatternPosition(o);for(let w=0;w<p.length;w+=1)for(let m=0;m<p.length;m+=1){let g=p[w],h=p[m];if(i[g][h]==null)for(let _=-2;_<=2;_+=1)for(let T=-2;T<=2;T+=1)_==-2||_==2||T==-2||T==2||_==0&&T==0?i[g+_][h+T]=!0:i[g+_][h+T]=!1}},C=function(p){let w=me.getBCHTypeNumber(o);for(let m=0;m<18;m+=1){let g=!p&&(w>>m&1)==1;i[Math.floor(m/3)][m%3+s-8-3]=g}for(let m=0;m<18;m+=1){let g=!p&&(w>>m&1)==1;i[m%3+s-8-3][Math.floor(m/3)]=g}},B=function(p,w){let m=a<<3|w,g=me.getBCHTypeInfo(m);for(let h=0;h<15;h+=1){let _=!p&&(g>>h&1)==1;h<6?i[h][8]=_:h<8?i[h+1][8]=_:i[s-15+h][8]=_}for(let h=0;h<15;h+=1){let _=!p&&(g>>h&1)==1;h<8?i[8][s-h-1]=_:h<9?i[8][15-h-1+1]=_:i[8][15-h-1]=_}i[s-8][8]=!p},M=function(p,w){let m=-1,g=s-1,h=7,_=0,T=me.getMaskFunction(w);for(let L=s-1;L>0;L-=2)for(L==6&&(L-=1);;){for(let S=0;S<2;S+=1)if(i[g][L-S]==null){let N=!1;_<p.length&&(N=(p[_]>>>h&1)==1),T(g,L-S)&&(N=!N),i[g][L-S]=N,h-=1,h==-1&&(_+=1,h=7)}if(g+=m,g<0||s<=g){g-=m,m=-m;break}}},j=function(p,w){let m=0,g=0,h=0,_=new Array(w.length),T=new Array(w.length);for(let A=0;A<w.length;A+=1){let P=w[A].dataCount,H=w[A].totalCount-P;g=Math.max(g,P),h=Math.max(h,H),_[A]=new Array(P);for(let W=0;W<_[A].length;W+=1)_[A][W]=255&p.getBuffer()[W+m];m+=P;let he=me.getErrorCorrectPolynomial(H),Me=Ye(_[A],he.getLength()-1).mod(he);T[A]=new Array(he.getLength()-1);for(let W=0;W<T[A].length;W+=1){let ye=W+Me.getLength()-T[A].length;T[A][W]=ye>=0?Me.getAt(ye):0}}let L=0;for(let A=0;A<w.length;A+=1)L+=w[A].totalCount;let S=new Array(L),N=0;for(let A=0;A<g;A+=1)for(let P=0;P<w.length;P+=1)A<_[P].length&&(S[N]=_[P][A],N+=1);for(let A=0;A<h;A+=1)for(let P=0;P<w.length;P+=1)A<T[P].length&&(S[N]=T[P][A],N+=1);return S},k=function(p,w,m){let g=jr.getRSBlocks(p,w),h=Gr();for(let T=0;T<m.length;T+=1){let L=m[T];h.put(L.getMode(),4),h.put(L.getLength(),me.getLengthInBits(L.getMode(),p)),L.write(h)}let _=0;for(let T=0;T<g.length;T+=1)_+=g[T].dataCount;if(h.getLengthInBits()>_*8)throw"code length overflow. ("+h.getLengthInBits()+">"+_*8+")";for(h.getLengthInBits()+4<=_*8&&h.put(0,4);h.getLengthInBits()%8!=0;)h.putBit(!1);for(;!(h.getLengthInBits()>=_*8||(h.put(236,8),h.getLengthInBits()>=_*8));)h.put(17,8);return j(h,g)};f.addData=function(p,w){w=w||"Byte";let m=null;switch(w){case"Numeric":m=xo(p);break;case"Alphanumeric":m=bo(p);break;case"Byte":m=wo(p);break;case"Kanji":m=Co(p);break;default:throw"mode:"+w}l.push(m),c=null},f.isDark=function(p,w){if(p<0||s<=p||w<0||s<=w)throw p+","+w;return i[p][w]},f.getModuleCount=function(){return s},f.make=function(){if(o<1){let p=1;for(;p<40;p++){let w=jr.getRSBlocks(p,a),m=Gr();for(let h=0;h<l.length;h++){let _=l[h];m.put(_.getMode(),4),m.put(_.getLength(),me.getLengthInBits(_.getMode(),p)),_.write(m)}let g=0;for(let h=0;h<w.length;h++)g+=w[h].dataCount;if(m.getLengthInBits()<=g*8)break}o=p}d(!1,b())},f.createTableTag=function(p,w){p=p||2,w=typeof w>"u"?p*4:w;let m="";m+='<table style="',m+=" border-width: 0px; border-style: none;",m+=" border-collapse: collapse;",m+=" padding: 0px; margin: "+w+"px;",m+='">',m+="<tbody>";for(let g=0;g<f.getModuleCount();g+=1){m+="<tr>";for(let h=0;h<f.getModuleCount();h+=1)m+='<td style="',m+=" border-width: 0px; border-style: none;",m+=" border-collapse: collapse;",m+=" padding: 0px; margin: 0px;",m+=" width: "+p+"px;",m+=" height: "+p+"px;",m+=" background-color: ",m+=f.isDark(g,h)?"#000000":"#ffffff",m+=";",m+='"/>';m+="</tr>"}return m+="</tbody>",m+="</table>",m},f.createSvgTag=function(p,w,m,g){let h={};typeof arguments[0]=="object"&&(h=arguments[0],p=h.cellSize,w=h.margin,m=h.alt,g=h.title),p=p||2,w=typeof w>"u"?p*4:w,m=typeof m=="string"?{text:m}:m||{},m.text=m.text||null,m.id=m.text?m.id||"qrcode-description":null,g=typeof g=="string"?{text:g}:g||{},g.text=g.text||null,g.id=g.text?g.id||"qrcode-title":null;let _=f.getModuleCount()*p+w*2,T,L,S,N,A="",P;for(P="l"+p+",0 0,"+p+" -"+p+",0 0,-"+p+"z ",A+='<svg version="1.1" xmlns="http://www.w3.org/2000/svg"',A+=h.scalable?"":' width="'+_+'px" height="'+_+'px"',A+=' viewBox="0 0 '+_+" "+_+'" ',A+=' preserveAspectRatio="xMinYMin meet"',A+=g.text||m.text?' role="img" aria-labelledby="'+re([g.id,m.id].join(" ").trim())+'"':"",A+=">",A+=g.text?'<title id="'+re(g.id)+'">'+re(g.text)+"</title>":"",A+=m.text?'<description id="'+re(m.id)+'">'+re(m.text)+"</description>":"",A+='<rect width="100%" height="100%" fill="white" cx="0" cy="0"/>',A+='<path d="',S=0;S<f.getModuleCount();S+=1)for(N=S*p+w,T=0;T<f.getModuleCount();T+=1)f.isDark(S,T)&&(L=T*p+w,A+="M"+L+","+N+P);return A+='" stroke="transparent" fill="black"/>',A+="</svg>",A},f.createDataURL=function(p,w){p=p||2,w=typeof w>"u"?p*4:w;let m=f.getModuleCount()*p+w*2,g=w,h=m-w;return Ro(m,m,function(_,T){if(g<=_&&_<h&&g<=T&&T<h){let L=Math.floor((_-g)/p),S=Math.floor((T-g)/p);return f.isDark(S,L)?0:1}else return 1})},f.createImgTag=function(p,w,m){p=p||2,w=typeof w>"u"?p*4:w;let g=f.getModuleCount()*p+w*2,h="";return h+="<img",h+=' src="',h+=f.createDataURL(p,w),h+='"',h+=' width="',h+=g,h+='"',h+=' height="',h+=g,h+='"',m&&(h+=' alt="',h+=re(m),h+='"'),h+="/>",h};let re=function(p){let w="";for(let m=0;m<p.length;m+=1){let g=p.charAt(m);switch(g){case"<":w+="&lt;";break;case">":w+="&gt;";break;case"&":w+="&amp;";break;case'"':w+="&quot;";break;default:w+=g;break}}return w},Qe=function(p){p=typeof p>"u"?2:p;let m=f.getModuleCount()*1+p*2,g=p,h=m-p,_,T,L,S,N,A={"\u2588\u2588":"\u2588","\u2588 ":"\u2580"," \u2588":"\u2584","  ":" "},P={"\u2588\u2588":"\u2580","\u2588 ":"\u2580"," \u2588":" ","  ":" "},H="";for(_=0;_<m;_+=2){for(L=Math.floor((_-g)/1),S=Math.floor((_+1-g)/1),T=0;T<m;T+=1)N="\u2588",g<=T&&T<h&&g<=_&&_<h&&f.isDark(L,Math.floor((T-g)/1))&&(N=" "),g<=T&&T<h&&g<=_+1&&_+1<h&&f.isDark(S,Math.floor((T-g)/1))?N+=" ":N+="\u2588",H+=p<1&&_+1>=h?P[N]:A[N];H+=`
`}return m%2&&p>0?H.substring(0,H.length-m-1)+Array(m+1).join("\u2580"):H.substring(0,H.length-1)};return f.createASCII=function(p,w){if(p=p||1,p<2)return Qe(w);p-=1,w=typeof w>"u"?p*2:w;let m=f.getModuleCount()*p+w*2,g=w,h=m-w,_,T,L,S,N=Array(p+1).join("\u2588\u2588"),A=Array(p+1).join("  "),P="",H="";for(_=0;_<m;_+=1){for(L=Math.floor((_-g)/p),H="",T=0;T<m;T+=1)S=1,g<=T&&T<h&&g<=_&&_<h&&f.isDark(L,Math.floor((T-g)/p))&&(S=0),H+=S?N:A;for(L=0;L<p;L+=1)P+=H+`
`}return P.substring(0,P.length-1)},f.renderTo2dContext=function(p,w){w=w||2;let m=f.getModuleCount();for(let g=0;g<m;g++)for(let h=0;h<m;h++)p.fillStyle=f.isDark(g,h)?"black":"white",p.fillRect(h*w,g*w,w,w)},f};Te.stringToBytes=function(e){let t=[];for(let r=0;r<e.length;r+=1){let n=e.charCodeAt(r);t.push(n&255)}return t};Te.createStringToBytes=function(e,t){let r=(function(){let o=_o(e),a=function(){let c=o.read();if(c==-1)throw"eof";return c},i=0,s={};for(;;){let c=o.read();if(c==-1)break;let l=a(),f=a(),d=a(),u=String.fromCharCode(c<<8|l),b=f<<8|d;s[u]=b,i+=1}if(i!=t)throw i+" != "+t;return s})(),n=63;return function(o){let a=[];for(let i=0;i<o.length;i+=1){let s=o.charCodeAt(i);if(s<128)a.push(s);else{let c=r[o.charAt(i)];typeof c=="number"?(c&255)==c?a.push(c):(a.push(c>>>8),a.push(c&255)):a.push(n)}}return a}};var K={MODE_NUMBER:1,MODE_ALPHA_NUM:2,MODE_8BIT_BYTE:4,MODE_KANJI:8},He={L:1,M:0,Q:3,H:2},de={PATTERN000:0,PATTERN001:1,PATTERN010:2,PATTERN011:3,PATTERN100:4,PATTERN101:5,PATTERN110:6,PATTERN111:7},me=(function(){let e=[[],[6,18],[6,22],[6,26],[6,30],[6,34],[6,22,38],[6,24,42],[6,26,46],[6,28,50],[6,30,54],[6,32,58],[6,34,62],[6,26,46,66],[6,26,48,70],[6,26,50,74],[6,30,54,78],[6,30,56,82],[6,30,58,86],[6,34,62,90],[6,28,50,72,94],[6,26,50,74,98],[6,30,54,78,102],[6,28,54,80,106],[6,32,58,84,110],[6,30,58,86,114],[6,34,62,90,118],[6,26,50,74,98,122],[6,30,54,78,102,126],[6,26,52,78,104,130],[6,30,56,82,108,134],[6,34,60,86,112,138],[6,30,58,86,114,142],[6,34,62,90,118,146],[6,30,54,78,102,126,150],[6,24,50,76,102,128,154],[6,28,54,80,106,132,158],[6,32,58,84,110,136,162],[6,26,54,82,110,138,166],[6,30,58,86,114,142,170]],t=1335,r=7973,n=21522,o={},a=function(i){let s=0;for(;i!=0;)s+=1,i>>>=1;return s};return o.getBCHTypeInfo=function(i){let s=i<<10;for(;a(s)-a(t)>=0;)s^=t<<a(s)-a(t);return(i<<10|s)^n},o.getBCHTypeNumber=function(i){let s=i<<12;for(;a(s)-a(r)>=0;)s^=r<<a(s)-a(r);return i<<12|s},o.getPatternPosition=function(i){return e[i-1]},o.getMaskFunction=function(i){switch(i){case de.PATTERN000:return function(s,c){return(s+c)%2==0};case de.PATTERN001:return function(s,c){return s%2==0};case de.PATTERN010:return function(s,c){return c%3==0};case de.PATTERN011:return function(s,c){return(s+c)%3==0};case de.PATTERN100:return function(s,c){return(Math.floor(s/2)+Math.floor(c/3))%2==0};case de.PATTERN101:return function(s,c){return s*c%2+s*c%3==0};case de.PATTERN110:return function(s,c){return(s*c%2+s*c%3)%2==0};case de.PATTERN111:return function(s,c){return(s*c%3+(s+c)%2)%2==0};default:throw"bad maskPattern:"+i}},o.getErrorCorrectPolynomial=function(i){let s=Ye([1],0);for(let c=0;c<i;c+=1)s=s.multiply(Ye([1,pe.gexp(c)],0));return s},o.getLengthInBits=function(i,s){if(1<=s&&s<10)switch(i){case K.MODE_NUMBER:return 10;case K.MODE_ALPHA_NUM:return 9;case K.MODE_8BIT_BYTE:return 8;case K.MODE_KANJI:return 8;default:throw"mode:"+i}else if(s<27)switch(i){case K.MODE_NUMBER:return 12;case K.MODE_ALPHA_NUM:return 11;case K.MODE_8BIT_BYTE:return 16;case K.MODE_KANJI:return 10;default:throw"mode:"+i}else if(s<41)switch(i){case K.MODE_NUMBER:return 14;case K.MODE_ALPHA_NUM:return 13;case K.MODE_8BIT_BYTE:return 16;case K.MODE_KANJI:return 12;default:throw"mode:"+i}else throw"type:"+s},o.getLostPoint=function(i){let s=i.getModuleCount(),c=0;for(let d=0;d<s;d+=1)for(let u=0;u<s;u+=1){let b=0,x=i.isDark(d,u);for(let E=-1;E<=1;E+=1)if(!(d+E<0||s<=d+E))for(let C=-1;C<=1;C+=1)u+C<0||s<=u+C||E==0&&C==0||x==i.isDark(d+E,u+C)&&(b+=1);b>5&&(c+=3+b-5)}for(let d=0;d<s-1;d+=1)for(let u=0;u<s-1;u+=1){let b=0;i.isDark(d,u)&&(b+=1),i.isDark(d+1,u)&&(b+=1),i.isDark(d,u+1)&&(b+=1),i.isDark(d+1,u+1)&&(b+=1),(b==0||b==4)&&(c+=3)}for(let d=0;d<s;d+=1)for(let u=0;u<s-6;u+=1)i.isDark(d,u)&&!i.isDark(d,u+1)&&i.isDark(d,u+2)&&i.isDark(d,u+3)&&i.isDark(d,u+4)&&!i.isDark(d,u+5)&&i.isDark(d,u+6)&&(c+=40);for(let d=0;d<s;d+=1)for(let u=0;u<s-6;u+=1)i.isDark(u,d)&&!i.isDark(u+1,d)&&i.isDark(u+2,d)&&i.isDark(u+3,d)&&i.isDark(u+4,d)&&!i.isDark(u+5,d)&&i.isDark(u+6,d)&&(c+=40);let l=0;for(let d=0;d<s;d+=1)for(let u=0;u<s;u+=1)i.isDark(u,d)&&(l+=1);let f=Math.abs(100*l/s/s-50)/5;return c+=f*10,c},o})(),pe=(function(){let e=new Array(256),t=new Array(256);for(let n=0;n<8;n+=1)e[n]=1<<n;for(let n=8;n<256;n+=1)e[n]=e[n-4]^e[n-5]^e[n-6]^e[n-8];for(let n=0;n<255;n+=1)t[e[n]]=n;let r={};return r.glog=function(n){if(n<1)throw"glog("+n+")";return t[n]},r.gexp=function(n){for(;n<0;)n+=255;for(;n>=256;)n-=255;return e[n]},r})(),Ye=function(e,t){if(typeof e.length>"u")throw e.length+"/"+t;let r=(function(){let o=0;for(;o<e.length&&e[o]==0;)o+=1;let a=new Array(e.length-o+t);for(let i=0;i<e.length-o;i+=1)a[i]=e[i+o];return a})(),n={};return n.getAt=function(o){return r[o]},n.getLength=function(){return r.length},n.multiply=function(o){let a=new Array(n.getLength()+o.getLength()-1);for(let i=0;i<n.getLength();i+=1)for(let s=0;s<o.getLength();s+=1)a[i+s]^=pe.gexp(pe.glog(n.getAt(i))+pe.glog(o.getAt(s)));return Ye(a,0)},n.mod=function(o){if(n.getLength()-o.getLength()<0)return n;let a=pe.glog(n.getAt(0))-pe.glog(o.getAt(0)),i=new Array(n.getLength());for(let s=0;s<n.getLength();s+=1)i[s]=n.getAt(s);for(let s=0;s<o.getLength();s+=1)i[s]^=pe.gexp(pe.glog(o.getAt(s))+a);return Ye(i,0).mod(o)},n},jr=(function(){let e=[[1,26,19],[1,26,16],[1,26,13],[1,26,9],[1,44,34],[1,44,28],[1,44,22],[1,44,16],[1,70,55],[1,70,44],[2,35,17],[2,35,13],[1,100,80],[2,50,32],[2,50,24],[4,25,9],[1,134,108],[2,67,43],[2,33,15,2,34,16],[2,33,11,2,34,12],[2,86,68],[4,43,27],[4,43,19],[4,43,15],[2,98,78],[4,49,31],[2,32,14,4,33,15],[4,39,13,1,40,14],[2,121,97],[2,60,38,2,61,39],[4,40,18,2,41,19],[4,40,14,2,41,15],[2,146,116],[3,58,36,2,59,37],[4,36,16,4,37,17],[4,36,12,4,37,13],[2,86,68,2,87,69],[4,69,43,1,70,44],[6,43,19,2,44,20],[6,43,15,2,44,16],[4,101,81],[1,80,50,4,81,51],[4,50,22,4,51,23],[3,36,12,8,37,13],[2,116,92,2,117,93],[6,58,36,2,59,37],[4,46,20,6,47,21],[7,42,14,4,43,15],[4,133,107],[8,59,37,1,60,38],[8,44,20,4,45,21],[12,33,11,4,34,12],[3,145,115,1,146,116],[4,64,40,5,65,41],[11,36,16,5,37,17],[11,36,12,5,37,13],[5,109,87,1,110,88],[5,65,41,5,66,42],[5,54,24,7,55,25],[11,36,12,7,37,13],[5,122,98,1,123,99],[7,73,45,3,74,46],[15,43,19,2,44,20],[3,45,15,13,46,16],[1,135,107,5,136,108],[10,74,46,1,75,47],[1,50,22,15,51,23],[2,42,14,17,43,15],[5,150,120,1,151,121],[9,69,43,4,70,44],[17,50,22,1,51,23],[2,42,14,19,43,15],[3,141,113,4,142,114],[3,70,44,11,71,45],[17,47,21,4,48,22],[9,39,13,16,40,14],[3,135,107,5,136,108],[3,67,41,13,68,42],[15,54,24,5,55,25],[15,43,15,10,44,16],[4,144,116,4,145,117],[17,68,42],[17,50,22,6,51,23],[19,46,16,6,47,17],[2,139,111,7,140,112],[17,74,46],[7,54,24,16,55,25],[34,37,13],[4,151,121,5,152,122],[4,75,47,14,76,48],[11,54,24,14,55,25],[16,45,15,14,46,16],[6,147,117,4,148,118],[6,73,45,14,74,46],[11,54,24,16,55,25],[30,46,16,2,47,17],[8,132,106,4,133,107],[8,75,47,13,76,48],[7,54,24,22,55,25],[22,45,15,13,46,16],[10,142,114,2,143,115],[19,74,46,4,75,47],[28,50,22,6,51,23],[33,46,16,4,47,17],[8,152,122,4,153,123],[22,73,45,3,74,46],[8,53,23,26,54,24],[12,45,15,28,46,16],[3,147,117,10,148,118],[3,73,45,23,74,46],[4,54,24,31,55,25],[11,45,15,31,46,16],[7,146,116,7,147,117],[21,73,45,7,74,46],[1,53,23,37,54,24],[19,45,15,26,46,16],[5,145,115,10,146,116],[19,75,47,10,76,48],[15,54,24,25,55,25],[23,45,15,25,46,16],[13,145,115,3,146,116],[2,74,46,29,75,47],[42,54,24,1,55,25],[23,45,15,28,46,16],[17,145,115],[10,74,46,23,75,47],[10,54,24,35,55,25],[19,45,15,35,46,16],[17,145,115,1,146,116],[14,74,46,21,75,47],[29,54,24,19,55,25],[11,45,15,46,46,16],[13,145,115,6,146,116],[14,74,46,23,75,47],[44,54,24,7,55,25],[59,46,16,1,47,17],[12,151,121,7,152,122],[12,75,47,26,76,48],[39,54,24,14,55,25],[22,45,15,41,46,16],[6,151,121,14,152,122],[6,75,47,34,76,48],[46,54,24,10,55,25],[2,45,15,64,46,16],[17,152,122,4,153,123],[29,74,46,14,75,47],[49,54,24,10,55,25],[24,45,15,46,46,16],[4,152,122,18,153,123],[13,74,46,32,75,47],[48,54,24,14,55,25],[42,45,15,32,46,16],[20,147,117,4,148,118],[40,75,47,7,76,48],[43,54,24,22,55,25],[10,45,15,67,46,16],[19,148,118,6,149,119],[18,75,47,31,76,48],[34,54,24,34,55,25],[20,45,15,61,46,16]],t=function(o,a){let i={};return i.totalCount=o,i.dataCount=a,i},r={},n=function(o,a){switch(a){case He.L:return e[(o-1)*4+0];case He.M:return e[(o-1)*4+1];case He.Q:return e[(o-1)*4+2];case He.H:return e[(o-1)*4+3];default:return}};return r.getRSBlocks=function(o,a){let i=n(o,a);if(typeof i>"u")throw"bad rs block @ typeNumber:"+o+"/errorCorrectionLevel:"+a;let s=i.length/3,c=[];for(let l=0;l<s;l+=1){let f=i[l*3+0],d=i[l*3+1],u=i[l*3+2];for(let b=0;b<f;b+=1)c.push(t(d,u))}return c},r})(),Gr=function(){let e=[],t=0,r={};return r.getBuffer=function(){return e},r.getAt=function(n){let o=Math.floor(n/8);return(e[o]>>>7-n%8&1)==1},r.put=function(n,o){for(let a=0;a<o;a+=1)r.putBit((n>>>o-a-1&1)==1)},r.getLengthInBits=function(){return t},r.putBit=function(n){let o=Math.floor(t/8);e.length<=o&&e.push(0),n&&(e[o]|=128>>>t%8),t+=1},r},xo=function(e){let t=K.MODE_NUMBER,r=e,n={};n.getMode=function(){return t},n.getLength=function(i){return r.length},n.write=function(i){let s=r,c=0;for(;c+2<s.length;)i.put(o(s.substring(c,c+3)),10),c+=3;c<s.length&&(s.length-c==1?i.put(o(s.substring(c,c+1)),4):s.length-c==2&&i.put(o(s.substring(c,c+2)),7))};let o=function(i){let s=0;for(let c=0;c<i.length;c+=1)s=s*10+a(i.charAt(c));return s},a=function(i){if("0"<=i&&i<="9")return i.charCodeAt(0)-48;throw"illegal char :"+i};return n},bo=function(e){let t=K.MODE_ALPHA_NUM,r=e,n={};n.getMode=function(){return t},n.getLength=function(a){return r.length},n.write=function(a){let i=r,s=0;for(;s+1<i.length;)a.put(o(i.charAt(s))*45+o(i.charAt(s+1)),11),s+=2;s<i.length&&a.put(o(i.charAt(s)),6)};let o=function(a){if("0"<=a&&a<="9")return a.charCodeAt(0)-48;if("A"<=a&&a<="Z")return a.charCodeAt(0)-65+10;switch(a){case" ":return 36;case"$":return 37;case"%":return 38;case"*":return 39;case"+":return 40;case"-":return 41;case".":return 42;case"/":return 43;case":":return 44;default:throw"illegal char :"+a}};return n},wo=function(e){let t=K.MODE_8BIT_BYTE,r=e,n=Te.stringToBytes(e),o={};return o.getMode=function(){return t},o.getLength=function(a){return n.length},o.write=function(a){for(let i=0;i<n.length;i+=1)a.put(n[i],8)},o},Co=function(e){let t=K.MODE_KANJI,r=e,n=Te.stringToBytes;(function(i,s){let c=n(i);if(c.length!=2||(c[0]<<8|c[1])!=s)throw"sjis not supported."})("\u53CB",38726);let o=n(e),a={};return a.getMode=function(){return t},a.getLength=function(i){return~~(o.length/2)},a.write=function(i){let s=o,c=0;for(;c+1<s.length;){let l=(255&s[c])<<8|255&s[c+1];if(33088<=l&&l<=40956)l-=33088;else if(57408<=l&&l<=60351)l-=49472;else throw"illegal char at "+(c+1)+"/"+l;l=(l>>>8&255)*192+(l&255),i.put(l,13),c+=2}if(c<s.length)throw"illegal char at "+(c+1)},a},Qr=function(){let e=[],t={};return t.writeByte=function(r){e.push(r&255)},t.writeShort=function(r){t.writeByte(r),t.writeByte(r>>>8)},t.writeBytes=function(r,n,o){n=n||0,o=o||r.length;for(let a=0;a<o;a+=1)t.writeByte(r[a+n])},t.writeString=function(r){for(let n=0;n<r.length;n+=1)t.writeByte(r.charCodeAt(n))},t.toByteArray=function(){return e},t.toString=function(){let r="";r+="[";for(let n=0;n<e.length;n+=1)n>0&&(r+=","),r+=e[n];return r+="]",r},t},yo=function(){let e=0,t=0,r=0,n="",o={},a=function(s){n+=String.fromCharCode(i(s&63))},i=function(s){if(s<0)throw"n:"+s;if(s<26)return 65+s;if(s<52)return 97+(s-26);if(s<62)return 48+(s-52);if(s==62)return 43;if(s==63)return 47;throw"n:"+s};return o.writeByte=function(s){for(e=e<<8|s&255,t+=8,r+=1;t>=6;)a(e>>>t-6),t-=6},o.flush=function(){if(t>0&&(a(e<<6-t),e=0,t=0),r%3!=0){let s=3-r%3;for(let c=0;c<s;c+=1)n+="="}},o.toString=function(){return n},o},_o=function(e){let t=e,r=0,n=0,o=0,a={};a.read=function(){for(;o<8;){if(r>=t.length){if(o==0)return-1;throw"unexpected end of file./"+o}let c=t.charAt(r);if(r+=1,c=="=")return o=0,-1;if(c.match(/^\s$/))continue;n=n<<6|i(c.charCodeAt(0)),o+=6}let s=n>>>o-8&255;return o-=8,s};let i=function(s){if(65<=s&&s<=90)return s-65;if(97<=s&&s<=122)return s-97+26;if(48<=s&&s<=57)return s-48+52;if(s==43)return 62;if(s==47)return 63;throw"c:"+s};return a},Eo=function(e,t){let r=e,n=t,o=new Array(e*t),a={};a.setPixel=function(l,f,d){o[f*r+l]=d},a.write=function(l){l.writeString("GIF87a"),l.writeShort(r),l.writeShort(n),l.writeByte(128),l.writeByte(0),l.writeByte(0),l.writeByte(0),l.writeByte(0),l.writeByte(0),l.writeByte(255),l.writeByte(255),l.writeByte(255),l.writeString(","),l.writeShort(0),l.writeShort(0),l.writeShort(r),l.writeShort(n),l.writeByte(0);let f=2,d=s(f);l.writeByte(f);let u=0;for(;d.length-u>255;)l.writeByte(255),l.writeBytes(d,u,255),u+=255;l.writeByte(d.length-u),l.writeBytes(d,u,d.length-u),l.writeByte(0),l.writeString(";")};let i=function(l){let f=l,d=0,u=0,b={};return b.write=function(x,E){if(x>>>E)throw"length over";for(;d+E>=8;)f.writeByte(255&(x<<d|u)),E-=8-d,x>>>=8-d,u=0,d=0;u=x<<d|u,d=d+E},b.flush=function(){d>0&&f.writeByte(u)},b},s=function(l){let f=1<<l,d=(1<<l)+1,u=l+1,b=c();for(let M=0;M<f;M+=1)b.add(String.fromCharCode(M));b.add(String.fromCharCode(f)),b.add(String.fromCharCode(d));let x=Qr(),E=i(x);E.write(f,u);let C=0,B=String.fromCharCode(o[C]);for(C+=1;C<o.length;){let M=String.fromCharCode(o[C]);C+=1,b.contains(B+M)?B=B+M:(E.write(b.indexOf(B),u),b.size()<4095&&(b.size()==1<<u&&(u+=1),b.add(B+M)),B=M)}return E.write(b.indexOf(B),u),E.write(d,u),E.flush(),x.toByteArray()},c=function(){let l={},f=0,d={};return d.add=function(u){if(d.contains(u))throw"dup key:"+u;l[u]=f,f+=1},d.size=function(){return f},d.indexOf=function(u){return l[u]},d.contains=function(u){return typeof l[u]<"u"},d};return a},Ro=function(e,t,r){let n=Eo(e,t);for(let s=0;s<t;s+=1)for(let c=0;c<e;c+=1)n.setPixel(c,s,r(c,s));let o=Qr();n.write(o);let a=yo(),i=o.toByteArray();for(let s=0;s<i.length;s+=1)a.writeByte(i[s]);return a.flush(),"data:image/gif;base64,"+a},Zr=Te,Qa=Te.stringToBytes;var To=[14,26,42,62,84,106,122,152,180,213];function Ao(e){let t=To.findIndex(r=>e.length+3<=r);return t===-1?10:t+1}var Xe=new Map;function yt(e){let t=Xe.get(e);if(t)return t;let r=Zr(Ao(e),"M");r.addData(e),r.make();let n=r.getModuleCount(),o="";for(let i=0;i<n;i++){let s=0;for(;s<n;){if(!r.isDark(i,s)){s++;continue}let c=s;for(;s<n&&r.isDark(i,s);)s++;o+=`M${c} ${i}h${s-c}v1H${c}z`}}let a={size:n,path:o};if(Xe.size>400){let i=Xe.keys().next().value;i!==void 0&&Xe.delete(i)}return Xe.set(e,a),a}var Ct="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";function Bo(e=10){let t=Math.max(0,e|0);if(t===0)return"";let r="";if(typeof crypto<"u"&&typeof crypto.getRandomValues=="function"){let n=new Uint32Array(t);crypto.getRandomValues(n);for(let o=0;o<t;o++)r+=Ct[n[o]%Ct.length]}else for(let n=0;n<t;n++)r+=Ct[Math.floor(Math.random()*Ct.length)];return r}function _t(e,t,r=!1){return!r||t.toUpperCase()==="UNIQUE"?e:`${e}-${Bo(10)}`}var Fo=.35,Lo=/^#.+#$/,nn=/\((?!\{[A-Za-z]\}\))[^)]*\)/g,on=/\[\[.*?\]\]|\[.*?\]|\{[A-Za-z0-9]\}|[^\s\[\]\{\}.,;:!?—•()]+|[.,;:!?—•()]+|\s+/g,Gt=/^\s*(\{[A-Za-z]\}|•|\[{1,2}(?:Completed|Accomplie|Completada|Vollbracht|Eseguita)\]{1,2})/i,Jr=/^[.,;:!?—]+$/,So=/^[.!?]+$/;function qe(e){return typeof e=="string"&&Lo.test(e.trim())}function ze(e){return e==null?"":String(e).trim().replace(/^#(.+)#$/,"$1")}function ae(e,t){if(e!=null&&e!==""){let r=Number(ze(e));if(Number.isFinite(r))return Math.round(r)}return t!=null&&Number.isFinite(Number(t))?Math.round(Number(t)):null}function an(e,t){if(be(e)!=="RARE")return{mainCost:!1,recallCost:!1,forest:!1,mountain:!1,ocean:!1};let r=(n,o,a)=>n?!0:!t||o===null?!1:o!==a;return{mainCost:r(qe(e.displayCosts?.main),ae(e.displayCosts?.main,e.mainCost),t?ae(t.displayCosts?.main,t.mainCost):null),recallCost:r(qe(e.displayCosts?.recall),ae(e.displayCosts?.recall,e.recallCost),t?ae(t.displayCosts?.recall,t.recallCost):null),forest:r(qe(e.displayPowers?.forest),ae(e.displayPowers?.forest,e.forestPower),t?ae(t.displayPowers?.forest,t.forestPower):null),mountain:r(qe(e.displayPowers?.mountain),ae(e.displayPowers?.mountain,e.mountainPower),t?ae(t.displayPowers?.mountain,t.mountainPower):null),ocean:r(qe(e.displayPowers?.ocean),ae(e.displayPowers?.ocean,e.oceanPower),t?ae(t.displayPowers?.ocean,t.oceanPower):null)}}function en(e){return e?.trim()?e.split(/  |\r?\n/).map(t=>t.trim()).filter(t=>t.length>0):[]}function Qt(e){return e.trim()?e.replace(nn,"").trim():""}function Mo(e){let t=[],r=0;for(let n of e.matchAll(nn)){let o=n.index??0;o>r&&t.push({isReminder:!1,text:e.slice(r,o)}),t.push({isReminder:!0,text:n[0]}),r=o+n[0].length}return r<e.length&&t.push({isReminder:!1,text:e.slice(r)}),t}function sn(e){return/^\s+$/.test(e)}function cn(e){return e.replace(/\u00a0/g," ").replace(/’/g,"'").toLowerCase()}function tn(e){return e.trim().replace(/^\[+|\]+$/g,"").toUpperCase()}function Zt(e){if(!e.trim())return[];let t=[];for(let r of e.matchAll(on))sn(r[0])||t.push(cn(r[0]));return t}function ko(e,t){let r=new Array(t.length+1).fill(0);for(let n=0;n<e.length;n++){let o=0;for(let a=0;a<t.length;a++){let i=r[a+1];r[a+1]=e[n]===t[a]?o+1:Math.max(r[a+1],r[a]),o=i}}return r[t.length]}function rn(e){let t=0;for(;t<e.length&&/\s/.test(e[t]);)t++;let r=e.length;for(;r>t&&/\s/.test(e[r-1]);)r--;return t>=r?e:`${e.slice(0,t)}#${e.slice(t,r)}#${e.slice(r)}`}function No(e,t){if(!t.trim()||t.includes("#"))return t;let r=Mo(t);if(e===null)return r.map(C=>C.isReminder?C.text:rn(C.text)).join("");let n=Zt(Qt(e)),o=[];for(let C=0;C<r.length;C++)if(!r[C].isReminder)for(let B of r[C].text.matchAll(on))o.push({segIndex:C,text:B[0],isSpace:sn(B[0])});let a=[];for(let C=0;C<o.length;C++)o[C].isSpace||a.push(C);if(a.length===0)return t;if(n.length===0)return r.map(C=>C.isReminder?C.text:rn(C.text)).join("");let i=n.length,s=a.length,c=a.map(C=>cn(o[C].text)),l=Array.from({length:i+1},()=>new Array(s+1).fill(0));for(let C=i-1;C>=0;C--)for(let B=s-1;B>=0;B--)l[C][B]=n[C]===c[B]?l[C+1][B+1]+1:Math.max(l[C+1][B],l[C][B+1]);let f=new Array(o.length).fill(!1),d=0,u=0;for(;d<i&&u<s;)n[d]===c[u]?(f[a[u]]=!0,d++,u++):l[d+1][u]>=l[d][u+1]?d++:u++;let b=new Array(o.length).fill(!1);for(let C of a)b[C]=!f[C];for(let C=1;C<a.length-1;C++){let B=a[C],M=a[C-1],j=a[C+1];if(!b[B]&&b[M]&&b[j]&&o[B].segIndex===o[M].segIndex&&o[B].segIndex===o[j].segIndex){let k=o[B].text;(k.length<=3||Jr.test(k))&&(b[B]=!0)}}if(a.length>1){let C=a[a.length-1],B=a[a.length-2];if(!b[C]&&b[B]&&o[C].segIndex===o[B].segIndex&&So.test(o[C].text)){let M=-1,j=!0;for(let k=0;k<a.length-1;k++)if(!b[a[k]]){if(k===0&&Gt.test(o[a[k]].text)){M=k;continue}if(k===1&&M===0&&Jr.test(o[a[k]].text))continue;j=!1;break}j&&(b[C]=!0)}}for(let C=1;C<o.length-1;C++)o[C].isSpace&&b[C-1]&&b[C+1]&&o[C].segIndex===o[C-1].segIndex&&o[C].segIndex===o[C+1].segIndex&&(b[C]=!0);let x=[],E=0;for(let C=0;C<r.length;C++){if(r[C].isReminder){x.push(r[C].text);continue}let B=!1;for(;E<o.length&&o[E].segIndex===C;)b[E]&&!B?(x.push("#"),B=!0):!b[E]&&B&&(x.push("#"),B=!1),x.push(o[E].text),E++;B&&x.push("#")}return x.join("")}function Jt(e,t){if(!t?.trim())return t??"";if(t.includes("#"))return t;let r=en(e),n=en(t);if(n.length===0)return t;let o=r.map(Qt),a=n.map(Qt),i=o.map(Zt),s=a.map(Zt),c=new Set,l=new Map;for(let d=0;d<s.length;d++)for(let u=0;u<i.length;u++)if(!c.has(u)&&s[d].length===i[u].length&&s[d].every((b,x)=>b===i[u][x])){l.set(d,u),c.add(u);break}let f=[];for(let d=0;d<s.length;d++)if(!l.has(d))for(let u=0;u<i.length;u++){if(c.has(u))continue;let b=i[u].length+s[d].length;if(b===0)continue;let x=2*ko(i[u],s[d])/b;x>=Fo&&f.push({ratio:x,ri:d,ci:u})}f.sort((d,u)=>u.ratio-d.ratio||d.ri-u.ri||d.ci-u.ci);for(let{ri:d,ci:u}of f)!l.has(d)&&!c.has(u)&&(l.set(d,u),c.add(u));for(let d=0;d<a.length;d++){if(l.has(d))continue;let u=Gt.exec(a[d]);if(!u)continue;let b=tn(u[1]);for(let x=0;x<o.length;x++){if(c.has(x))continue;let E=Gt.exec(o[x]);if(E&&tn(E[1])===b){l.set(d,x),c.add(x);break}}}return n.map((d,u)=>{let b=l.get(u);return No(b!==void 0?r[b]:null,d)}).join(`
`)}var ln="ac-card-renderer-styles",fn="ac-card-renderer-fonts",Po="/assets/card-renderer",Et="http://www.w3.org/2000/svg",$o="1.3983 -0.3983 0 0 0  0 1 0 0 0  0 -0.0429 1.0429 0 0  0 0 0 1 0",Io=0;function vo(e,t){let r=e.createElementNS(Et,"svg");r.setAttribute("class","ac-card-color-filter"),r.setAttribute("width","0"),r.setAttribute("height","0"),r.setAttribute("aria-hidden","true");let n=e.createElementNS(Et,"defs"),o=e.createElementNS(Et,"filter");o.setAttribute("id",t),o.setAttribute("color-interpolation-filters","linearRGB");let a=e.createElementNS(Et,"feColorMatrix");return a.setAttribute("type","matrix"),a.setAttribute("values",$o),o.appendChild(a),n.appendChild(o),r.appendChild(n),r}function mn(e){return(e&&e.trim()?e:Po).replace(/\/+$/,"")}function Ke(e){return e.replace(/[&<>"']/g,t=>{switch(t){case"&":return"&amp;";case"<":return"&lt;";case">":return"&gt;";case'"':return"&quot;";default:return"&#39;"}})}function G(e){return`${(e/U*100).toFixed(3)}cqw`}function Tt(e){let t=Number.isFinite(e?.zoom)?Math.min(300,Math.max(100,Number(e.zoom))):fe.zoom,r=Number.isFinite(e?.x)?Math.min(100,Math.max(0,Number(e.x))):fe.x,n=Number.isFinite(e?.y)?Math.min(100,Math.max(0,Number(e.y))):fe.y,o=!!e?.flipX;return{zoom:t,x:r,y:n,flipX:o}}function Ve(e){let t=mn(e);return`
@font-face {
  font-family: 'HapticPro';
  src: url('${t}/fonts/HapticPro-Regular.woff2') format('woff2'),
       url('${t}/fonts/HapticPro-Regular.ttf') format('truetype');
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'HapticPro';
  src: url('${t}/fonts/HapticPro-Extrabold.woff2') format('woff2'),
       url('${t}/fonts/HapticPro-Extrabold.ttf') format('truetype');
  font-weight: 800;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'HapticPro';
  src: url('${t}/fonts/Jali_Greek_Variable_Italic.otf') format('opentype');
  font-weight: 400;
  font-style: italic;
  font-display: swap;
}
@font-face {
  font-family: 'alteredicons';
  src: url('${t}/fonts/alteredicons.woff2') format('woff2');
  font-weight: normal;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'NotoSansSymbols-circled';
  src: url('${t}/fonts/NotoSansSymbols-circled.woff2') format('woff2');
  font-weight: normal;
  font-style: normal;
  font-display: swap;
}
`}var we=`
.ac-card-face {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 744 / 1039;
  container-type: inline-size;
  border-radius: 4.5% / 3.22%;
  overflow: hidden;
  background: #141414;
  color: #ffffff;
  font-family: 'HapticPro', 'Helvetica Neue', Arial, sans-serif;
  line-height: 1;
  text-align: left;
  isolation: isolate;
  user-select: none;
  -webkit-font-smoothing: antialiased;
  box-sizing: border-box;
}

.ac-card-face.is-black-bleed {
  background: #000000;
}

.ac-card-face *,
.ac-card-face *::before,
.ac-card-face *::after {
  box-sizing: border-box;
}

.ac-card-color-filter {
  position: absolute;
  width: 0;
  height: 0;
  overflow: hidden;
  pointer-events: none;
}

.ac-card-art-stage {
  position: absolute;
  inset: 0;
  overflow: hidden;
  z-index: 1;
  background: #1c1917;
}

.ac-card-face.is-black-bleed .ac-card-color-filter {
  position: absolute;
  width: 0;
  height: 0;
  overflow: hidden;
  pointer-events: none;
}

.ac-card-art-stage {
  inset: 0.27%;
}

.ac-card-art-pan {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.ac-card-art-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.ac-card-art-img.is-loading {
  opacity: 0;
}

.ac-card-art-img.is-broken,
.ac-card-set-logo.is-broken {
  visibility: hidden;
}

/* Biome badges sit UNDER the frame PNG so the frame edge masks their left border cleanly. */
.ac-card-biome-badges {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
}

.ac-card-biome-badge {
  position: absolute;
  left: 14.75%;
  width: 25.5cqw;
  height: auto;
  transform: translate(-50%, -50%);
  filter: drop-shadow(0 0.806cqw 1.613cqw #000000);
}

.ac-card-biome-badge--f { top: 23.5%; }
.ac-card-biome-badge--m { top: 30.25%; }
.ac-card-biome-badge--o { top: 37%; }

.ac-card-frame-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: fill;
  z-index: 3;
  pointer-events: none;
}

.ac-card-exalted-panel {
  position: absolute;
  z-index: 3;
  left: 4.8%;
  right: 4.8%;
  bottom: 6.1%;
  border-radius: 1.8cqw;
  background: rgba(34, 28, 42, 0.72);
  border: 0.24cqw solid rgba(212, 174, 134, 0.78);
  pointer-events: none;
}

.ac-card-exalted-echo-bar {
  position: absolute;
  left: 0;
  right: 22.8%;
  bottom: 0;
  border-bottom-left-radius: 1.55cqw;
  background: rgba(74, 54, 92, 0.84);
  border-top: 0.2cqw solid rgba(212, 174, 134, 0.55);
}

.ac-card-exalted-qr-box {
  position: absolute;
  z-index: 3;
  left: 84.5%;
  top: 86.75%;
  width: 21cqw;
  height: 21cqw;
  transform: translate(-50%, -50%);
  background: #ffffff;
  border-radius: 1.5cqw;
  pointer-events: none;
}

.ac-card-cost {
  position: absolute;
  z-index: 4;
  transform: translate(-50%, -50%);
  font-weight: 800;
  color: #ffffff;
  text-shadow: 0 0.672cqw 1.344cqw #000000;
  line-height: 1;
  white-space: nowrap;
  pointer-events: none;
}

.ac-card-cost--main {
  left: 10.15%;
  top: 8.3%;
  font-size: 7.796cqw;
}

.ac-card-cost--recall {
  left: 17.3%;
  top: 12.35%;
  font-size: 6.452cqw;
}

.ac-card-cost.is-rare-diff {
  color: #f6cc64;
}

.ac-card-title {
  position: absolute;
  z-index: 4;
  left: 50%;
  max-width: 61%;
  transform: translate(-50%, -50%);
  text-align: center;
  font-weight: 800;
  font-size: 4.570cqw;
  color: #ffffff;
  line-height: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}

.ac-card-face.is-hero .ac-card-title,
.ac-card-face.is-permanent .ac-card-title {
  max-width: 68%;
}

.ac-card-type {
  position: absolute;
  z-index: 4;
  left: 50%;
  max-width: 61%;
  transform: translate(-50%, -50%);
  text-align: center;
  font-weight: 400;
  font-size: 3.763cqw;
  color: #000000;
  line-height: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}

.ac-card-face.is-hero .ac-card-type,
.ac-card-face.is-permanent .ac-card-type {
  max-width: 68%;
}

.ac-card-biomes {
  position: absolute;
  z-index: 4;
  inset: 0;
  pointer-events: none;
}

.ac-card-biome-row {
  position: absolute;
  left: 12.1%;
  transform: translate(-50%, -50%);
  font-weight: 400;
  font-size: 6.183cqw;
  line-height: 1;
  color: #ffffff;
  text-shadow: 0 0.672cqw 1.344cqw #000000;
}

.ac-card-biome-row--f { top: 24%; }
.ac-card-biome-row--m { top: 30.5%; }
.ac-card-biome-row--o { top: 37%; }

.ac-card-biome-row.is-rare-diff {
  color: #f6cc64;
}

.ac-card-hero-stats {
  position: absolute;
  z-index: 4;
  left: 0;
  right: 0;
  top: 64.6%;
  transform: translateY(-50%);
  pointer-events: none;
}

.ac-card-hero-slot-group {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.7cqw;
}

.ac-card-hero-slot-group--reserve {
  left: 20%;
  width: 23.5%;
}

.ac-card-hero-slot-group--landmarks {
  left: 56.5%;
  width: 23.5%;
}

.ac-card-hero-slot-label {
  font-size: 2.419cqw;
  font-weight: 400;
  letter-spacing: 0.02em;
  color: #ffffff;
  text-transform: uppercase;
  white-space: nowrap;
}

.ac-card-hero-slots {
  display: flex;
  align-items: center;
  gap: 0.403cqw;
}

.ac-card-hero-rect {
  display: block;
  width: 1.747cqw;
  height: 2.688cqw;
  border-radius: 0.08cqw;
  background: #ffffff;
}

.ac-card-perm-reminder {
  position: absolute;
  z-index: 4;
  left: 18.2%;
  right: 7.5%;
  transform: translateY(-50%);
  font-style: italic;
  font-weight: 400;
  line-height: 1.15;
  pointer-events: none;
}

.ac-card-effects {
  position: absolute;
  z-index: 4;
  overflow: hidden;
  font-weight: 400;
  line-height: 1.2;
  pointer-events: none;
}

.ac-card-effects.is-flex {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding-top: 0.45cqw;
  padding-bottom: 0.25cqw;
}

.ac-card-vpad {
  display: block;
  height: 0;
}

.ac-card-effects .ac-card-line {
  display: block;
  margin: 0 0 0.22em;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}

.ac-card-effects .ac-card-line:last-child {
  margin-bottom: 0;
}

.ac-card-flavor {
  display: block;
}

.ac-card-flavor.is-hidden {
  display: none;
}

.ac-card-flavor-rule {
  display: block;
  width: 72%;
  height: 0.2cqw;
  margin: 0.48em 0 0.36em;
  background: currentColor;
  opacity: 0.35;
}

.ac-card-effects.is-flex .ac-card-flavor-rule {
  width: 92%;
}

.ac-card-flavor-text {
  display: block;
  font-style: italic;
  font-weight: 400;
  font-size: 0.92em;
  line-height: 1.18;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}

.ac-card-effects .b {
  font-weight: 800;
}

.ac-card-effects .i {
  font-style: italic;
}

.ac-card-effects .u {
  text-decoration: underline;
  text-underline-offset: 0.1em;
}

.ac-card-effects .rem {
  font-size: 0.87em;
  color: #544d46;
}

.ac-card-effects.is-dark-box .rem {
  color: rgba(255, 255, 255, 0.72);
}

.ac-card-effects .gold {
  color: #896728;
}

.ac-card-effects.is-dark-box .gold {
  color: #f6cc64;
}

.ac-card-effects .glyph {
  display: inline-block;
  vertical-align: -0.09em;
  margin: 0 0.04em 0 0.01em;
  font-family: 'alteredicons', sans-serif;
  font-style: normal;
  font-weight: 400;
  line-height: 1;
}

.ac-card-effects .num {
  display: inline-block;
  vertical-align: -0.09em;
  margin: 0 0.03em;
  font-family: 'alteredicons', sans-serif;
  font-size: 1.04em;
  font-style: normal;
  font-weight: 400;
  line-height: 1;
}

.ac-card-effects .num.rem {
  font-size: 0.905em;
}

.ac-card-qr-spacer-top {
  float: right;
  width: 0;
}

.ac-card-qr-spacer {
  float: right;
  clear: right;
  width: 21cqw;
  height: 100cqw;
}

.ac-card-echo {
  position: absolute;
  z-index: 4;
  left: 8%;
  width: 64.5%;
  top: 82%;
  bottom: 6.3%;
  padding-top: 0.45cqw;
  padding-bottom: 0.25cqw;
  display: flex;
  align-items: center;
  color: #ffffff;
  font-weight: 400;
  line-height: 1.18;
  overflow: hidden;
  pointer-events: none;
}

.ac-card-echo-inner {
  display: block;
  width: 100%;
}

.ac-card-echo .ac-card-line {
  display: block;
  margin: 0 0 0.18em;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}

.ac-card-echo .ac-card-line:last-child {
  margin-bottom: 0;
}

.ac-card-echo .b { font-weight: 800; }
.ac-card-echo .i { font-style: italic; }
.ac-card-echo .u { text-decoration: underline; text-underline-offset: 0.1em; }
.ac-card-echo .rem {
  font-size: 0.87em;
  color: rgba(255, 255, 255, 0.72);
}
.ac-card-echo .gold { color: #f6cc64; }
.ac-card-echo .glyph {
  display: inline-block;
  vertical-align: -0.09em;
  margin: 0 0.04em 0 0.01em;
  font-family: 'alteredicons', sans-serif;
  font-style: normal;
  font-weight: 400;
  line-height: 1;
}
.ac-card-echo .num {
  display: inline-block;
  vertical-align: -0.09em;
  margin: 0 0.03em;
  font-family: 'alteredicons', sans-serif;
  font-size: 1.04em;
  font-style: normal;
  font-weight: 400;
  line-height: 1;
}
.ac-card-echo .num.rem {
  font-size: 0.905em;
}

.ac-card-qr {
  position: absolute;
  z-index: 4;
  left: 84.5%;
  top: calc(86.75% + 0.134cqw);
  width: 18.5cqw;
  height: 18.5cqw;
  transform: translate(-50%, -50%);
  background: #ffffff;
  pointer-events: none;
}

.ac-card-qr svg {
  display: block;
  width: 100%;
  height: 100%;
  shape-rendering: crispEdges;
}

.ac-card-qr-logo {
  position: absolute;
  z-index: 5;
  left: 84.5%;
  top: 86.75%;
  width: calc(18.5cqw * 0.22 * 1.24);
  height: calc(18.5cqw * 0.22 * 1.24);
  padding: calc(18.5cqw * 0.22 * 0.12);
  transform: translate(-50%, -50%);
  background: #ffffff;
  pointer-events: none;
}

.ac-card-qr-logo img {
  display: block;
  width: 100%;
  height: 100%;
}

.ac-card-set-logo {
  position: absolute;
  z-index: 4;
  left: 7%;
  top: 96%;
  width: 6cqw;
  height: 3.5%;
  object-fit: contain;
  transform: translate(-50%, -50%);
  filter: brightness(0) invert(1);
  pointer-events: none;
}

.ac-card-set-logo.is-custom {
  filter: none;
}

.ac-card-foot {
  position: absolute;
  z-index: 4;
  left: 52%;
  top: 95.2%;
  transform: translate(-50%, -50%);
  font-size: 2.688cqw;
  font-weight: 400;
  color: #ffffff;
  white-space: pre;
  line-height: 1;
  pointer-events: none;
}

.ac-card-face.is-bravos .ac-card-set-logo {
  top: 95.25%;
}

.ac-card-pen {
  font-family: 'alteredicons', sans-serif;
  font-style: normal;
  font-weight: 400;
  line-height: 0;
}
`;function At(e,t){let r=e??(typeof document<"u"?document:void 0);if(!r?.head)return;let n=r.getElementById(ln);if(n)n.textContent!==we&&(n.textContent=we);else{let i=r.createElement("style");i.id=ln,i.textContent=we,r.head.appendChild(i)}let o=Ve(t),a=r.getElementById(fn);if(a)a.textContent!==o&&(a.textContent=o);else{let i=r.createElement("style");i.id=fn,i.textContent=o,r.head.appendChild(i)}}async function rr(e){At(void 0,e),!(typeof document>"u"||!("fonts"in document)||typeof document.fonts?.load!="function")&&await Promise.allSettled([document.fonts.load("400 24px HapticPro"),document.fonts.load("800 24px HapticPro"),document.fonts.load("italic 400 24px HapticPro"),document.fonts.load("24px alteredicons"),document.fonts.load("24px NotoSansSymbols-circled")])}function pn(e){return e?typeof e=="string"?{url:e,revoke:!1}:typeof URL<"u"&&typeof URL.createObjectURL=="function"?{url:URL.createObjectURL(e),revoke:!0}:null:null}function Oo(e,t,r){let n=0,o=null,a=!1,i=l=>{a||(a=!0,e.classList.remove("is-loading"),l===null?e.classList.add("is-broken"):e.classList.remove("is-broken"),r?.(l))},s=l=>{if(!a){if(l!==null&&e.naturalWidth>0&&typeof e.decode=="function"){e.decode().catch(()=>{}).finally(()=>i(l));return}i(l)}},c=()=>{if(n>=t.length){s(null);return}let l=t[n++];if(!l){c();return}o=l,e.src=l,e.complete&&e.naturalWidth>0&&s(o)};e.addEventListener("load",()=>s(o),{once:!0}),e.addEventListener("error",()=>{n<t.length?c():s(null)}),c()}function Do(e){let{size:t,path:r}=yt(e);return`<svg viewBox="0 0 ${t} ${t}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" aria-label="${Ke(e)}"><rect width="${t}" height="${t}" fill="#ffffff"/><path d="${r}" fill="#000000"/></svg>`}function Uo(e,t){let r=e.displayPowers?.[t];if(r!=null&&r!==""){let o=Number(ze(r));if(Number.isFinite(o))return Math.max(0,Math.round(o))}let n=t==="forest"?e.forestPower:t==="mountain"?e.mountainPower:e.oceanPower;return Number.isFinite(n)?Math.max(0,Math.round(Number(n))):0}var un={en:{forest:"Forest",mountain:"Mountain",ocean:"Ocean"},fr:{forest:"For\xEAt",mountain:"Montagne",ocean:"Oc\xE9an"},es:{forest:"Bosque",mountain:"Monta\xF1a",ocean:"Oc\xE9ano"},de:{forest:"Wald",mountain:"Gebirge",ocean:"Ozean"},it:{forest:"Foresta",mountain:"Montagna",ocean:"Oceano"}},dn={en:{main:"Hand cost",recall:"Reserve cost"},fr:{main:"Co\xFBt de main",recall:"Co\xFBt de r\xE9serve"},es:{main:"Coste de mano",recall:"Coste de reserva"},de:{main:"Handkosten",recall:"Reservekosten"},it:{main:"Costo di mano",recall:"Costo di riserva"}};function Ho(e){let t=(e.cardType?.reference??"").trim().toUpperCase();return t==="TOKEN_MANA"?!1:e.forestPower!=null||e.mountainPower!=null||e.oceanPower!=null||e.displayPowers?.forest!=null||e.displayPowers?.mountain!=null||e.displayPowers?.ocean!=null?!0:t==="TOKEN"?!1:e.mainCost!=null||e.recallCost!=null}function Yo(e,t=!1){let r=e.length;return t?r>=32?30:r>=24?35:40:r>=34?26:r>=26?30:34}function Xo(e){let t=e.length;return t>=42?21:t>=36?23:t>=31?25:28}var er=78.2,Rt=.48;function tr(e,t,r,n,o=""){let a=Math.max(12,Math.floor(n/100*U/(t*Rt))),i=Math.max(10,Math.floor(.64*U/(t*Rt))),s=t*1.2/z*100,c=t*.22/z*100,l=r;if(e.forEach((f,d)=>{let u=f.reduce((x,E)=>x+(E.kind==="text"?E.text.length:2),0),b=Math.max(1,u);for(;b>0;){let x=l+s<=er?a:i;b-=x,l+=s}d<e.length-1&&(l+=c)}),o){let f=t*.92,d=f*1.18/z*100,u=Math.max(12,Math.floor(n/100*U/(f*Rt))),b=Math.max(10,Math.floor(.64*U/(f*Rt)));e.length>0&&(l+=t*.85/z*100);let x=o.length;for(;x>0;){let E=l+d<=er?u:b;x-=E,l+=d}}return l-r}function qo(e,t,r,n,o,a=""){let i=Math.max(0,n-r),s=tr(e,t,r,o,a);if(s>=i)return 0;let c=r+(i-s)/2,l=tr(e,t,c,o,a);return Math.max(0,Math.min(i-l,(i-l)/2))*(z/U)}function zo(e){let t=e.length;return t>=105?18:t>=75?20:22}function Ko(e){let t=e.length;return t>=60?16:t>=50?18:20}function Vo(e,t,r){let n=pn(t.setLogoSource);if(n)return{sources:[n.url],isCustom:!0,revokeUrl:n.revoke?n.url:void 0};let o=ht(e.set,{cdnUrl:t.cdnUrl,communityCdnUrl:t.communityCdnUrl}),a=(e.set?.reference??ue(e.reference??"")).toUpperCase(),i=[];return o&&i.push(o),a&&Or.has(a)&&i.push(`${r}/logos/${a}.svg`),i.push(`${r}/logos/Altered-Swirl.svg`),{sources:i,isCustom:!!o}}function Ce(e,t={},r){let n=r??document,o=mn(t.assetsBaseUrl);At(n,o);let a=oe(t.locale??e.forge?.lang),i=xt(e),s=be(e),c=an(e,t.commonCard),l=De(e,a),f=Ue[l],d=bt(l),u=Tt(t.bgTransform??e.artConfig??e.forge?.bgTransform),b=(e.set?.reference??ue(e.reference??"")).toUpperCase(),x=n.createElement("span");x.className="ac-card-face",f.blackBleed&&x.classList.add("is-black-bleed"),s==="UNIQUE"&&x.classList.add("is-unique"),i==="BR"&&x.classList.add("is-bravos"),f.category==="hero"&&x.classList.add("is-hero"),(f.category==="landpermanent"||f.category==="exppermanent"||f.category==="feat"||l==="tok_perm"||l==="tok_ne_perm")&&x.classList.add("is-permanent"),x.dataset.reference=e.reference??"",x.dataset.frameType=l,x.dataset.locale=a;let E=[],C=[],B=(y,R,F)=>{C.push(new Promise(I=>{Oo(y,R,O=>{F?.(O),I()})}))},M=n.createElement("span");M.className="ac-card-art-stage";let j=n.createElement("span");j.className="ac-card-art-pan";let k=n.createElement("img");k.className="ac-card-art-img is-loading",k.alt=q(e.name,a),k.crossOrigin="anonymous",k.decoding="async",t.eager&&k.setAttribute("fetchpriority","high");let re=u,Qe=!1,p=y=>{j.style.transformOrigin=`${y.x}% ${y.y}%`,j.style.transform=`scale(${y.zoom/100})`,k.style.objectPosition=`${y.flipX?100-y.x:y.x}% ${y.y}%`,k.style.transform=y.flipX?"scaleX(-1)":"none"},w=y=>{re=Tt(y),p(Qe?fe:re)};w(u);let m=`${o}/img/ALT_OFFICIAL_CARDBACK.png`,g=pn(t.illustrationSource),h;g?(g.revoke&&E.push(g.url),h=g.url===m?[g.url]:[g.url,m]):(h=pt(e,d,{cdnUrl:t.cdnUrl,communityCdnUrl:t.communityCdnUrl,locale:a}),h.includes(m)||h.push(m));let _=null,T=null,L=y=>{y?(_||(T=`ac-cr-adobe-${++Io}`,_=vo(n,T),x.insertBefore(_,x.firstChild)),k.style.filter=`url(#${T})`,x.dataset.artColorFix="adobe-rgb"):(k.style.filter="",delete x.dataset.artColorFix,_&&(_.remove(),_=null,T=null))};B(k,h,y=>{let R=y===null||y===m;Qe=R,x.dataset.artStatus=R?"fallback":"loaded",x.classList.toggle("is-art-fallback",R),L(!R&&$e(y)),p(R?fe:re),t.onArtStatus?.(R?"fallback":"loaded")}),j.appendChild(k),M.appendChild(j),x.appendChild(M);let S=f.showBiomes&&Ho(e),N=S?wt.map(y=>Uo(e,y.key)):[];if(S){let y=qr(N),R=n.createElement("span");R.className="ac-card-biome-badges",wt.forEach((F,I)=>{let O=y[I],D=n.createElement("img");D.className=`ac-card-biome-badge ac-card-biome-badge--${F.row}`,D.alt="",D.crossOrigin="anonymous",B(D,[`${o}/biomes/ALT_COMPONENT_${F.file}_${zr[O]}.svg`]),R.appendChild(D)}),x.appendChild(R)}let A=n.createElement("img");A.className="ac-card-frame-img",A.alt="",A.crossOrigin="anonymous",A.decoding="sync";let P=`${o}/${Xr(i,l)}`;if(B(A,[P]),x.appendChild(A),f.exaltedSpellPanel){let y=n.createElement("span");y.className="ac-card-exalted-panel";let R=Math.max(52,f.boxTop-.8);if(y.style.top=`${R.toFixed(2)}%`,f.hasEchoBox){let I=n.createElement("span");I.className="ac-card-exalted-echo-bar";let O=Math.max(1,93.9-R);I.style.height=`${((93.9-82)/O*100).toFixed(2)}%`,y.appendChild(I)}x.appendChild(y);let F=n.createElement("span");F.className="ac-card-exalted-qr-box",x.appendChild(F)}let H=dn[a]??dn.en,he=e.mainCost!==void 0&&e.mainCost!==null?String(e.mainCost):ze(e.displayCosts?.main);if(f.showMainCost&&he!==""){let y=n.createElement("span");y.className=c.mainCost?"ac-card-cost ac-card-cost--main is-rare-diff":"ac-card-cost ac-card-cost--main",y.setAttribute("aria-label",`${H.main} ${he}`),y.textContent=he,x.appendChild(y)}let Ze=e.recallCost!==void 0&&e.recallCost!==null?String(e.recallCost):ze(e.displayCosts?.recall);if(f.showRecallCost&&Ze!==""){let y=n.createElement("span");y.className=c.recallCost?"ac-card-cost ac-card-cost--recall is-rare-diff":"ac-card-cost ac-card-cost--recall",y.setAttribute("aria-label",`${H.recall} ${Ze}`),y.textContent=Ze,x.appendChild(y)}let Me=q(e.name,a),W=n.createElement("span");W.className="ac-card-title",W.style.top=`${f.cardNameY}%`,W.style.fontSize=G(Yo(Me,f.category==="hero")),W.textContent=Me,x.appendChild(W);let ye=Vr(e,a);if(ye){let y=n.createElement("span");y.className="ac-card-type",y.style.top=`calc(${f.cardTypeY}% + 0.04em)`,y.style.fontSize=G(Xo(ye)),y.textContent=ye,x.appendChild(y)}if(S){let y=un[a]??un.en,R=n.createElement("span");R.className="ac-card-biomes",R.setAttribute("role","list"),wt.forEach((F,I)=>{let O=n.createElement("span");O.className=c[F.key]?`ac-card-biome-row ac-card-biome-row--${F.row} is-rare-diff`:`ac-card-biome-row ac-card-biome-row--${F.row}`,O.setAttribute("role","listitem"),O.setAttribute("aria-label",`${y[F.key]} ${N[I]}`),O.textContent=String(N[I]),R.appendChild(O)}),x.appendChild(R)}if(f.showHeroStats){let y=n.createElement("span");y.className="ac-card-hero-stats";let R=e.reserve,F=typeof R=="number"&&Number.isFinite(R)&&R>0?Math.min(8,Math.round(R)):2,I=e.permanent,O=vr.test(e.reference??"")?3:2,D=typeof I=="number"&&Number.isFinite(I)&&I>0?Math.min(8,Math.round(I)):O,Y=Ur(a),X=n.createElement("span");X.className="ac-card-hero-slot-group ac-card-hero-slot-group--reserve",X.innerHTML=`<span class="ac-card-hero-slot-label">${Ke(Y.reserve)}</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(F)}</span>`;let ee=n.createElement("span");ee.className="ac-card-hero-slot-group ac-card-hero-slot-group--landmarks",ee.innerHTML=`<span class="ac-card-hero-slot-label">${Ke(Y.landmarks)}</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(D)}</span>`,y.appendChild(X),y.appendChild(ee),x.appendChild(y)}if(f.permanentTextY!=null&&f.permanentReminderKind){let y=Dr(f.permanentReminderKind,a),R=n.createElement("span");R.className="ac-card-perm-reminder",R.style.top=`${f.permanentTextY}%`,R.style.color=f.permanentTextColor??"#000000",R.style.fontSize=G(zo(y)),R.textContent=y,x.appendChild(R)}let ke=q(e.mainEffect,a),Ne=Oe(e.echoEffect,a),Nt=t.commonCard?q(t.commonCard.mainEffect,a):"",Pt=t.commonCard?Oe(t.commonCard.echoEffect,a):"";if(f.category==="feat"){if(!Ne.trim()){let y=ve(ke);y.completed&&(ke=y.main,Ne=y.completed)}if(t.commonCard&&!Pt.trim()){let y=ve(Nt);y.completed&&(Nt=y.main,Pt=y.completed)}}s==="RARE"&&t.commonCard&&(ke=Jt(Nt,ke),Ne=Jt(Pt,Ne));let Z=Ee(ke),Je=Ee(Ne),et=q(e.flavorText,a).trim(),$t=et.length>0&&f.category!=="hero"&&f.category!=="token",$=null,v=null,ie=0,tt=!1;if(Z.length>0||$t){let y=Wt(Z);ie=Z.length>0?Sr(y,Z.length,f.maxEffectPx??31,!!f.compactNarrow):Math.min(f.maxEffectPx??31,28);let R=f.effectsX===7?86:85,F=f.effectsX===7?65.5:64.5,I=f.compactNarrow&&!f.hasEchoBox?F:R;tt=f.hasEchoBox||!!f.compactNarrow,$=n.createElement("span");let O=f.effectsColor.trim().toUpperCase()==="#FFFFFF";$.className=["ac-card-effects",tt&&"is-flex",O&&"is-dark-box"].filter(Boolean).join(" "),$.style.left=`${f.effectsX}%`,$.style.width=`${I}%`,$.style.top=`${f.boxTop}%`,$.style.bottom=`${(100-f.boxBottom).toFixed(2)}%`,$.style.color=f.effectsColor,$.style.fontSize=G(ie);let D=Math.max(0,f.boxBottom-f.boxTop),Y=$t&&(Z.length===0||tr(Z,ie,f.boxTop,I,et)<=D-1.5),X=$t?`<span class="ac-card-flavor${Y?"":" is-hidden"}">${Z.length>0?'<span class="ac-card-flavor-rule" aria-hidden="true"></span>':""}<span class="ac-card-flavor-text">${Ke(et)}</span></span>`:"";if(tt)$.innerHTML=gt(Z)+X;else{let ee=Math.max(0,er-f.boxTop)*(z/U),lt=ee>0?`${ee.toFixed(2)}cqw`:"0",se=qo(Z,ie,f.boxTop,f.boxBottom,R,Y?et:""),xe=`<span class="ac-card-qr-spacer-top" style="height:${lt}"></span><span class="ac-card-qr-spacer"></span><span class="ac-card-vpad" style="height:${se.toFixed(3)}cqw"></span>`;$.innerHTML=xe+gt(Z)+X}v=$.querySelector(".ac-card-flavor"),x.appendChild($)}let ne=null,rt=0;f.hasEchoBox&&Je.length>0&&(rt=Mr(Wt(Je),Je.length),ne=n.createElement("span"),ne.className="ac-card-echo",ne.style.fontSize=G(rt),ne.innerHTML=`<span class="ac-card-echo-inner">${gt(Je)}</span>`,x.appendChild(ne));let Kn=_t(e.reference??"",s,t.qrNonce??!1),It=n.createElement("span");It.className="ac-card-qr",It.innerHTML=Do(Kn),x.appendChild(It);let nt=n.createElement("span");nt.className="ac-card-qr-logo",nt.setAttribute("aria-hidden","true");let ot=n.createElement("img");if(ot.alt="",ot.crossOrigin="anonymous",B(ot,[`${o}/logos/Altered-Swirl.svg`]),nt.appendChild(ot),x.appendChild(nt),!(f.bakedFugueLogo&&b==="FUGUE"&&!t.setLogoSource&&!e.set?.hasLogo)){let y=Vo(e,t,o);y.revokeUrl&&E.push(y.revokeUrl);let R=n.createElement("img");R.className="ac-card-set-logo"+(y.isCustom?" is-custom":""),R.alt=e.set?.reference??ue(e.reference??""),R.crossOrigin="anonymous",B(R,y.sources),x.appendChild(R)}let vt=Kr(e,a),at=Wr(e),st=t.footerCredit??"Altered Fan Content",Vn=at?`${vt} \xB7  X ${at} \xB7 ${st}`:`${vt} \xB7 ${st}`,ce=n.createElement("span");ce.className="ac-card-foot",ce.style.fontSize=G(Ko(Vn));let Ot=n.createElement("span");if(Ot.className="ac-card-collector",Ot.textContent=vt,ce.appendChild(Ot),at){ce.appendChild(n.createTextNode(" \xB7  "));let y=n.createElement("span");y.className="ac-card-artist",y.innerHTML=`<span class="ac-card-pen" aria-hidden="true">${Lr}</span> ${Ke(at)}`,ce.appendChild(y)}if(st){ce.appendChild(n.createTextNode(" \xB7 "));let y=n.createElement("span");y.className="ac-card-credit",y.textContent=st,ce.appendChild(y)}x.appendChild(ce);let Dt=!1,Ut=!1,ge=0,it=()=>{if(Dt||Ut)return;let y=x.clientWidth;if(y){Ut=!0;try{if($&&ie>0){let R=$.clientHeight;if(R>0){let F=ie;$.style.fontSize=G(F);let I=Math.max(1,.6/100*y),O=Math.max(2,1.1/100*y);if(tt){for(v&&v.classList.add("is-hidden");F>13&&$.scrollHeight>R+1;)F-=1,$.style.fontSize=G(F);if(v&&(Z.length===0||F===ie)){v.classList.remove("is-hidden");let Y=Array.from($.querySelectorAll(".ac-card-line"))[0]??v,X=Math.max(0,v.offsetTop+v.offsetHeight-Y.offsetTop);if($.scrollHeight>R+1||X>0&&X>R-O)if(Z.length===0)for(;F>14&&($.scrollHeight>R+1||v.offsetHeight>R-I);)F-=1,$.style.fontSize=G(F);else v.classList.add("is-hidden")}}else{let D=$.querySelector(".ac-card-vpad"),Y=Array.from($.querySelectorAll(".ac-card-line"));if(D&&(Y.length>0||v)){let X=se=>{let xe=Y[0]??(se?v:null),le=se&&v?v:Y[Y.length-1];return!xe||!le?0:Math.max(0,le.offsetTop+le.offsetHeight-xe.offsetTop)};if(v&&v.classList.add("is-hidden"),D.style.height="0px",Y.length>0)for(;F>13&&X(!1)>R-I;)F-=1,$.style.fontSize=G(F);let ee=!1;if(v&&(Y.length===0||F===ie))if(v.classList.remove("is-hidden"),Y.length===0){for(;F>14&&X(!0)>R-I;)F-=1,$.style.fontSize=G(F);ee=!0}else X(!0)<=R-O?ee=!0:v.classList.add("is-hidden");let lt=se=>{let xe=.0015*y;D.style.height="0px";let le=X(se),J=Math.max(0,Math.min(R-le,(R-le)/2+xe));for(let wr=0;wr<5;wr++){D.style.height=`${J.toFixed(1)}px`;let Pe=X(se),ft=Math.max(0,Math.min(R-Pe,(R-Pe)/2+xe));if(Math.abs(ft-J)<.8){J=ft;break}Pe>R?J=Math.max(0,J/2):Math.abs(Pe-le)<1?J=ft:J=(J+ft)/2,le=Pe}D.style.height=`${J.toFixed(1)}px`;let Yt=X(se);return se&&Y.length>0&&Yt>R-I?!1:(J+Yt>R&&(J=Math.max(0,R-Yt)),D.style.height=`${(J/y*100).toFixed(3)}cqw`,!0)};!lt(ee)&&v&&(v.classList.add("is-hidden"),lt(!1))}}}}if(ne&&rt>0){let R=ne.clientHeight;if(R>0){let F=rt;for(ne.style.fontSize=G(F);F>10&&ne.scrollHeight>R+1;)F-=1,ne.style.fontSize=G(F)}}}finally{Ut=!1}}},Ht=()=>{Dt||(typeof requestAnimationFrame=="function"?(ge&&cancelAnimationFrame(ge),ge=requestAnimationFrame(()=>{ge=0,it()})):it())},ct;typeof ResizeObserver<"u"&&(ct=new ResizeObserver(()=>Ht()),ct.observe(x)),"fonts"in n&&n.fonts?.ready&&n.fonts.ready.then(()=>Ht()),Ht();let Wn=Promise.allSettled(C).then(()=>{it(),x.dataset.ready="true",t.onReady?.()});return{element:x,ready:Wn,updateBgTransform:w,relayout:it,cleanup:()=>{Dt=!0,ge&&typeof cancelAnimationFrame=="function"&&(cancelAnimationFrame(ge),ge=0),ct?.disconnect(),ct=void 0;for(let y of E)try{URL.revokeObjectURL(y)}catch{}}}}function hn(e,t){if(e.match(/^[a-z]+:\/\//i))return e;if(e.match(/^\/\//))return window.location.protocol+e;if(e.match(/^[a-z]+:/i))return e;let r=document.implementation.createHTMLDocument(),n=r.createElement("base"),o=r.createElement("a");return r.head.appendChild(n),r.body.appendChild(o),t&&(n.href=t),o.href=e,o.href}var gn=(()=>{let e=0,t=()=>`0000${(Math.random()*36**4<<0).toString(36)}`.slice(-4);return()=>(e+=1,`u${t()}${e}`)})();function te(e){let t=[];for(let r=0,n=e.length;r<n;r++)t.push(e[r]);return t}var Ae=null;function Ft(e={}){return Ae||(e.includeStyleProperties?(Ae=e.includeStyleProperties,Ae):(Ae=te(window.getComputedStyle(document.documentElement)),Ae))}function Bt(e,t){let n=(e.ownerDocument.defaultView||window).getComputedStyle(e).getPropertyValue(t);return n?parseFloat(n.replace("px","")):0}function Wo(e){let t=Bt(e,"border-left-width"),r=Bt(e,"border-right-width");return e.clientWidth+t+r}function jo(e){let t=Bt(e,"border-top-width"),r=Bt(e,"border-bottom-width");return e.clientHeight+t+r}function nr(e,t={}){let r=t.width||Wo(e),n=t.height||jo(e);return{width:r,height:n}}function xn(){let e,t;try{t=process}catch{}let r=t&&t.env?t.env.devicePixelRatio:null;return r&&(e=parseInt(r,10),Number.isNaN(e)&&(e=1)),e||window.devicePixelRatio||1}var Q=16384;function bn(e){(e.width>Q||e.height>Q)&&(e.width>Q&&e.height>Q?e.width>e.height?(e.height*=Q/e.width,e.width=Q):(e.width*=Q/e.height,e.height=Q):e.width>Q?(e.height*=Q/e.width,e.width=Q):(e.width*=Q/e.height,e.height=Q))}function Be(e){return new Promise((t,r)=>{let n=new Image;n.onload=()=>{n.decode().then(()=>{requestAnimationFrame(()=>t(n))})},n.onerror=r,n.crossOrigin="anonymous",n.decoding="async",n.src=e})}async function Go(e){return Promise.resolve().then(()=>new XMLSerializer().serializeToString(e)).then(encodeURIComponent).then(t=>`data:image/svg+xml;charset=utf-8,${t}`)}async function wn(e,t,r){let n="http://www.w3.org/2000/svg",o=document.createElementNS(n,"svg"),a=document.createElementNS(n,"foreignObject");return o.setAttribute("width",`${t}`),o.setAttribute("height",`${r}`),o.setAttribute("viewBox",`0 0 ${t} ${r}`),a.setAttribute("width","100%"),a.setAttribute("height","100%"),a.setAttribute("x","0"),a.setAttribute("y","0"),a.setAttribute("externalResourcesRequired","true"),o.appendChild(a),a.appendChild(e),Go(o)}var V=(e,t)=>{if(e instanceof t)return!0;let r=Object.getPrototypeOf(e);return r===null?!1:r.constructor.name===t.name||V(r,t)};function Qo(e){let t=e.getPropertyValue("content");return`${e.cssText} content: '${t.replace(/'|"/g,"")}';`}function Zo(e,t){return Ft(t).map(r=>{let n=e.getPropertyValue(r),o=e.getPropertyPriority(r);return`${r}: ${n}${o?" !important":""};`}).join(" ")}function Jo(e,t,r,n){let o=`.${e}:${t}`,a=r.cssText?Qo(r):Zo(r,n);return document.createTextNode(`${o}{${a}}`)}function Cn(e,t,r,n){let o=window.getComputedStyle(e,r),a=o.getPropertyValue("content");if(a===""||a==="none")return;let i=gn();try{t.className=`${t.className} ${i}`}catch{return}let s=document.createElement("style");s.appendChild(Jo(i,r,o,n)),t.appendChild(s)}function yn(e,t,r){Cn(e,t,":before",r),Cn(e,t,":after",r)}var _n="application/font-woff",En="image/jpeg",ea={woff:_n,woff2:_n,ttf:"application/font-truetype",eot:"application/vnd.ms-fontobject",png:"image/png",jpg:En,jpeg:En,gif:"image/gif",tiff:"image/tiff",svg:"image/svg+xml",webp:"image/webp"};function ta(e){let t=/\.([^./]*?)$/g.exec(e);return t?t[1]:""}function Fe(e){let t=ta(e).toLowerCase();return ea[t]||""}function ra(e){return e.split(/,/)[1]}function We(e){return e.search(/^(data:)/)!==-1}function ar(e,t){return`data:${t};base64,${e}`}async function sr(e,t,r){let n=await fetch(e,t);if(n.status===404)throw new Error(`Resource "${n.url}" not found`);let o=await n.blob();return new Promise((a,i)=>{let s=new FileReader;s.onerror=i,s.onloadend=()=>{try{a(r({res:n,result:s.result}))}catch(c){i(c)}},s.readAsDataURL(o)})}var or={};function na(e,t,r){let n=e.replace(/\?.*/,"");return r&&(n=e),/ttf|otf|eot|woff2?/i.test(n)&&(n=n.replace(/.*\//,"")),t?`[${t}]${n}`:n}async function Le(e,t,r){let n=na(e,t,r.includeQueryParams);if(or[n]!=null)return or[n];r.cacheBust&&(e+=(/\?/.test(e)?"&":"?")+new Date().getTime());let o;try{let a=await sr(e,r.fetchRequestInit,({res:i,result:s})=>(t||(t=i.headers.get("Content-Type")||""),ra(s)));o=ar(a,t)}catch(a){o=r.imagePlaceholder||"";let i=`Failed to fetch resource: ${e}`;a&&(i=typeof a=="string"?a:a.message),i&&console.warn(i)}return or[n]=o,o}async function oa(e){let t=e.toDataURL();return t==="data:,"?e.cloneNode(!1):Be(t)}async function aa(e,t){if(e.currentSrc){let a=document.createElement("canvas"),i=a.getContext("2d");a.width=e.clientWidth,a.height=e.clientHeight,i?.drawImage(e,0,0,a.width,a.height);let s=a.toDataURL();return Be(s)}let r=e.poster,n=Fe(r),o=await Le(r,n,t);return Be(o)}async function sa(e,t){var r;try{if(!((r=e?.contentDocument)===null||r===void 0)&&r.body)return await je(e.contentDocument.body,t,!0)}catch{}return e.cloneNode(!1)}async function ia(e,t){return V(e,HTMLCanvasElement)?oa(e):V(e,HTMLVideoElement)?aa(e,t):V(e,HTMLIFrameElement)?sa(e,t):e.cloneNode(Rn(e))}var ca=e=>e.tagName!=null&&e.tagName.toUpperCase()==="SLOT",Rn=e=>e.tagName!=null&&e.tagName.toUpperCase()==="SVG";async function la(e,t,r){var n,o;if(Rn(t))return t;let a=[];return ca(e)&&e.assignedNodes?a=te(e.assignedNodes()):V(e,HTMLIFrameElement)&&(!((n=e.contentDocument)===null||n===void 0)&&n.body)?a=te(e.contentDocument.body.childNodes):a=te(((o=e.shadowRoot)!==null&&o!==void 0?o:e).childNodes),a.length===0||V(e,HTMLVideoElement)||await a.reduce((i,s)=>i.then(()=>je(s,r)).then(c=>{c&&t.appendChild(c)}),Promise.resolve()),t}function fa(e,t,r){let n=t.style;if(!n)return;let o=window.getComputedStyle(e);o.cssText?(n.cssText=o.cssText,n.transformOrigin=o.transformOrigin):Ft(r).forEach(a=>{let i=o.getPropertyValue(a);a==="font-size"&&i.endsWith("px")&&(i=`${Math.floor(parseFloat(i.substring(0,i.length-2)))-.1}px`),V(e,HTMLIFrameElement)&&a==="display"&&i==="inline"&&(i="block"),a==="d"&&t.getAttribute("d")&&(i=`path(${t.getAttribute("d")})`),n.setProperty(a,i,o.getPropertyPriority(a))})}function ua(e,t){V(e,HTMLTextAreaElement)&&(t.innerHTML=e.value),V(e,HTMLInputElement)&&t.setAttribute("value",e.value)}function da(e,t){if(V(e,HTMLSelectElement)){let n=Array.from(t.children).find(o=>e.value===o.getAttribute("value"));n&&n.setAttribute("selected","")}}function ma(e,t,r){return V(t,Element)&&(fa(e,t,r),yn(e,t,r),ua(e,t),da(e,t)),t}async function pa(e,t){let r=e.querySelectorAll?e.querySelectorAll("use"):[];if(r.length===0)return e;let n={};for(let a=0;a<r.length;a++){let s=r[a].getAttribute("xlink:href");if(s){let c=e.querySelector(s),l=document.querySelector(s);!c&&l&&!n[s]&&(n[s]=await je(l,t,!0))}}let o=Object.values(n);if(o.length){let a="http://www.w3.org/1999/xhtml",i=document.createElementNS(a,"svg");i.setAttribute("xmlns",a),i.style.position="absolute",i.style.width="0",i.style.height="0",i.style.overflow="hidden",i.style.display="none";let s=document.createElementNS(a,"defs");i.appendChild(s);for(let c=0;c<o.length;c++)s.appendChild(o[c]);e.appendChild(i)}return e}async function je(e,t,r){return!r&&t.filter&&!t.filter(e)?null:Promise.resolve(e).then(n=>ia(n,t)).then(n=>la(e,n,t)).then(n=>ma(e,n,t)).then(n=>pa(n,t))}var Tn=/url\((['"]?)([^'"]+?)\1\)/g,ha=/url\([^)]+\)\s*format\((["']?)([^"']+)\1\)/g,ga=/src:\s*(?:url\([^)]+\)\s*format\([^)]+\)[,;]\s*)+/g;function xa(e){let t=e.replace(/([.*+?^${}()|\[\]\/\\])/g,"\\$1");return new RegExp(`(url\\(['"]?)(${t})(['"]?\\))`,"g")}function ba(e){let t=[];return e.replace(Tn,(r,n,o)=>(t.push(o),r)),t.filter(r=>!We(r))}async function wa(e,t,r,n,o){try{let a=r?hn(t,r):t,i=Fe(t),s;if(o){let c=await o(a);s=ar(c,i)}else s=await Le(a,i,n);return e.replace(xa(t),`$1${s}$3`)}catch{}return e}function Ca(e,{preferredFontFormat:t}){return t?e.replace(ga,r=>{for(;;){let[n,,o]=ha.exec(r)||[];if(!o)return"";if(o===t)return`src: ${n};`}}):e}function ir(e){return e.search(Tn)!==-1}async function Lt(e,t,r){if(!ir(e))return e;let n=Ca(e,r);return ba(n).reduce((a,i)=>a.then(s=>wa(s,i,t,r)),Promise.resolve(n))}async function Se(e,t,r){var n;let o=(n=t.style)===null||n===void 0?void 0:n.getPropertyValue(e);if(o){let a=await Lt(o,null,r);return t.style.setProperty(e,a,t.style.getPropertyPriority(e)),!0}return!1}async function ya(e,t){await Se("background",e,t)||await Se("background-image",e,t),await Se("mask",e,t)||await Se("-webkit-mask",e,t)||await Se("mask-image",e,t)||await Se("-webkit-mask-image",e,t)}async function _a(e,t){let r=V(e,HTMLImageElement);if(!(r&&!We(e.src))&&!(V(e,SVGImageElement)&&!We(e.href.baseVal)))return;let n=r?e.src:e.href.baseVal,o=await Le(n,Fe(n),t);await new Promise((a,i)=>{e.onload=a,e.onerror=t.onImageErrorHandler?(...c)=>{try{a(t.onImageErrorHandler(...c))}catch(l){i(l)}}:i;let s=e;s.decode&&(s.decode=a),s.loading==="lazy"&&(s.loading="eager"),r?(e.srcset="",e.src=o):e.href.baseVal=o})}async function Ea(e,t){let n=te(e.childNodes).map(o=>cr(o,t));await Promise.all(n).then(()=>e)}async function cr(e,t){V(e,Element)&&(await ya(e,t),await _a(e,t),await Ea(e,t))}function An(e,t){let{style:r}=e;t.backgroundColor&&(r.backgroundColor=t.backgroundColor),t.width&&(r.width=`${t.width}px`),t.height&&(r.height=`${t.height}px`);let n=t.style;return n!=null&&Object.keys(n).forEach(o=>{r[o]=n[o]}),e}var Bn={};async function Fn(e){let t=Bn[e];if(t!=null)return t;let n=await(await fetch(e)).text();return t={url:e,cssText:n},Bn[e]=t,t}async function Ln(e,t){let r=e.cssText,n=/url\(["']?([^"')]+)["']?\)/g,a=(r.match(/url\([^)]+\)/g)||[]).map(async i=>{let s=i.replace(n,"$1");return s.startsWith("https://")||(s=new URL(s,e.url).href),sr(s,t.fetchRequestInit,({result:c})=>(r=r.replace(i,`url(${c})`),[i,c]))});return Promise.all(a).then(()=>r)}function Sn(e){if(e==null)return[];let t=[],r=/(\/\*[\s\S]*?\*\/)/gi,n=e.replace(r,""),o=new RegExp("((@.*?keyframes [\\s\\S]*?){([\\s\\S]*?}\\s*?)})","gi");for(;;){let c=o.exec(n);if(c===null)break;t.push(c[0])}n=n.replace(o,"");let a=/@import[\s\S]*?url\([^)]*\)[\s\S]*?;/gi,i="((\\s*?(?:\\/\\*[\\s\\S]*?\\*\\/)?\\s*?@media[\\s\\S]*?){([\\s\\S]*?)}\\s*?})|(([\\s\\S]*?){([\\s\\S]*?)})",s=new RegExp(i,"gi");for(;;){let c=a.exec(n);if(c===null){if(c=s.exec(n),c===null)break;a.lastIndex=s.lastIndex}else s.lastIndex=a.lastIndex;t.push(c[0])}return t}async function Ra(e,t){let r=[],n=[];return e.forEach(o=>{if("cssRules"in o)try{te(o.cssRules||[]).forEach((a,i)=>{if(a.type===CSSRule.IMPORT_RULE){let s=i+1,c=a.href,l=Fn(c).then(f=>Ln(f,t)).then(f=>Sn(f).forEach(d=>{try{o.insertRule(d,d.startsWith("@import")?s+=1:o.cssRules.length)}catch(u){console.error("Error inserting rule from remote css",{rule:d,error:u})}})).catch(f=>{console.error("Error loading remote css",f.toString())});n.push(l)}})}catch(a){let i=e.find(s=>s.href==null)||document.styleSheets[0];o.href!=null&&n.push(Fn(o.href).then(s=>Ln(s,t)).then(s=>Sn(s).forEach(c=>{i.insertRule(c,i.cssRules.length)})).catch(s=>{console.error("Error loading remote stylesheet",s)})),console.error("Error inlining remote css file",a)}}),Promise.all(n).then(()=>(e.forEach(o=>{if("cssRules"in o)try{te(o.cssRules||[]).forEach(a=>{r.push(a)})}catch(a){console.error(`Error while reading CSS rules from ${o.href}`,a)}}),r))}function Ta(e){return e.filter(t=>t.type===CSSRule.FONT_FACE_RULE).filter(t=>ir(t.style.getPropertyValue("src")))}async function Aa(e,t){if(e.ownerDocument==null)throw new Error("Provided element is not within a Document");let r=te(e.ownerDocument.styleSheets),n=await Ra(r,t);return Ta(n)}function Mn(e){return e.trim().replace(/["']/g,"")}function Ba(e){let t=new Set;function r(n){(n.style.fontFamily||getComputedStyle(n).fontFamily).split(",").forEach(a=>{t.add(Mn(a))}),Array.from(n.children).forEach(a=>{a instanceof HTMLElement&&r(a)})}return r(e),t}async function kn(e,t){let r=await Aa(e,t),n=Ba(e);return(await Promise.all(r.filter(a=>n.has(Mn(a.style.fontFamily))).map(a=>{let i=a.parentStyleSheet?a.parentStyleSheet.href:null;return Lt(a.cssText,i,t)}))).join(`
`)}async function Nn(e,t){let r=t.fontEmbedCSS!=null?t.fontEmbedCSS:t.skipFonts?null:await kn(e,t);if(r){let n=document.createElement("style"),o=document.createTextNode(r);n.appendChild(o),e.firstChild?e.insertBefore(n,e.firstChild):e.appendChild(n)}}async function Fa(e,t={}){let{width:r,height:n}=nr(e,t),o=await je(e,t,!0);return await Nn(o,t),await cr(o,t),An(o,t),await wn(o,r,n)}async function Pn(e,t={}){let{width:r,height:n}=nr(e,t),o=await Fa(e,t),a=await Be(o),i=document.createElement("canvas"),s=i.getContext("2d"),c=t.pixelRatio||xn(),l=t.canvasWidth||r,f=t.canvasHeight||n;return i.width=l*c,i.height=f*c,t.skipAutoScale||bn(i),i.style.width=`${l}`,i.style.height=`${f}`,t.backgroundColor&&(s.fillStyle=t.backgroundColor,s.fillRect(0,0,i.width,i.height)),s.drawImage(a,0,0,i.width,i.height),i}var lr=640,fr=227,La=["en","fr","es","de","it"],$n=new Map;function Sa(e){let t="";for(let n=0;n<e.length;n+=32768)t+=String.fromCharCode(...e.subarray(n,n+32768));return btoa(t)}async function Ge(e,t="font/woff2"){try{let r=await fetch(e,{mode:"cors"});if(!r.ok)return null;let n=await r.arrayBuffer();return`data:${t};base64,${Sa(new Uint8Array(n))}`}catch{return null}}function vn(e="/assets/card-renderer"){let t=e.replace(/\/+$/,""),r=$n.get(t);if(r)return r;let n=(async()=>{let[o,a,i,s,c]=await Promise.all([Ge(`${t}/fonts/HapticPro-Regular.woff2`,"font/woff2"),Ge(`${t}/fonts/HapticPro-Extrabold.woff2`,"font/woff2"),Ge(`${t}/fonts/Jali_Greek_Variable_Italic.otf`,"font/otf"),Ge(`${t}/fonts/alteredicons.woff2`,"font/woff2"),Ge(`${t}/fonts/NotoSansSymbols-circled.woff2`,"font/woff2")]);if(!o&&!a&&!i&&!s&&!c)return Ve(t);let l=[];return o&&l.push(`@font-face{font-family:'HapticPro';src:url('${o}') format('woff2');font-weight:400;font-style:normal;}`),a&&l.push(`@font-face{font-family:'HapticPro';src:url('${a}') format('woff2');font-weight:800;font-style:normal;}`),i&&l.push(`@font-face{font-family:'HapticPro';src:url('${i}') format('opentype');font-weight:400;font-style:italic;}`),s&&l.push(`@font-face{font-family:'alteredicons';src:url('${s}') format('woff2');font-weight:normal;font-style:normal;}`),c&&l.push(`@font-face{font-family:'NotoSansSymbols-circled';src:url('${c}') format('woff2');font-weight:normal;font-style:normal;}`),l.join(`
`)})();return $n.set(t,n),n}function ur(e){return new Promise((t,r)=>{let n=new Image;n.crossOrigin="anonymous",n.onload=()=>t(n),n.onerror=()=>r(new Error(`Failed to load image: ${e}`)),n.src=e})}var St=new Float32Array(256);for(let e=0;e<256;e++)St[e]=Math.pow(e/255,563/256);function dr(e){if(e<=0)return 0;if(e>=1)return 255;let t=e<=.0031308?12.92*e:1.055*Math.pow(e,1/2.4)-.055;return Math.max(0,Math.min(255,Math.round(t*255)))}function Ma(e){let t=e.getContext("2d");if(!t)return;let r=t.getImageData(0,0,e.width,e.height),n=r.data;for(let o=0;o<n.length;o+=4){if(n[o+3]===0)continue;let a=St[n[o]],i=St[n[o+1]],s=St[n[o+2]];n[o]=dr(1.3983*a-.3983*i),n[o+1]=dr(i),n[o+2]=dr(-.0429*i+1.0429*s)}t.putImageData(r,0,0)}function ka(e,t){if(typeof File<"u"&&t instanceof File)return!1;let r=(e.reference??"").trim();if(!r||mt(r)||e.hasCommunityImages)return!1;let n=(e.set?.reference||ue(r)).trim();if(!dt(n))return!1;let o=(t.type??"").toLowerCase();return o===""||o==="image/webp"}async function Na(e,t,r){let n=t.illustrationSource;if(n){if(typeof n=="string"){let c=typeof t.adobeRgbSource=="boolean"?t.adobeRgbSource:$e(n);return{img:await ur(n),cleanup:()=>{},adobeRgbSource:c}}let s=URL.createObjectURL(n);try{let c=await ur(s),l=typeof t.adobeRgbSource=="boolean"?t.adobeRgbSource:ka(e,n);return{img:c,cleanup:()=>URL.revokeObjectURL(s),adobeRgbSource:l}}catch(c){throw URL.revokeObjectURL(s),c}}let o=oe(t.locale??e.forge?.lang),a=bt(De(e,o)),i=[...pt(e,a,{cdnUrl:t.cdnUrl,communityCdnUrl:t.communityCdnUrl,locale:o}),`${r}/img/ALT_OFFICIAL_CARDBACK.png`];for(let s of i)try{let c=await ur(s),l=typeof t.adobeRgbSource=="boolean"?t.adobeRgbSource:$e(s);return{img:c,cleanup:()=>{},adobeRgbSource:l}}catch{}throw new Error(`No illustration could be loaded for ${e.reference}`)}function Pa(e,t,r=U,n=z){let o=document.createElement("canvas");o.width=r,o.height=n;let a=o.getContext("2d");if(!a)throw new Error("2D canvas context unavailable");let i=e.naturalWidth||e.width||r,s=e.naturalHeight||e.height||n,c=Math.max(r/i,n/s)*(t.zoom/100),l=i*c,f=s*c,d=t.x/100,u=t.y/100,b=(n-f)*u;if(a.fillStyle="#000000",a.fillRect(0,0,r,n),t.flipX){a.save(),a.translate(r,0),a.scale(-1,1);let x=(r-l)*(1-d);a.drawImage(e,x,b,l,f),a.restore()}else{let x=(r-l)*d;a.drawImage(e,x,b,l,f)}return o}function $a(e){let t=document.createElement("canvas");t.width=lr,t.height=fr;let r=t.getContext("2d");if(!r)throw new Error("2D canvas context unavailable");let n=e.width,o=Math.round(n*fr/lr),a=Math.round(e.height*.21);return r.drawImage(e,0,a,n,o,0,0,lr,fr),t}function Mt(e,t,r){return new Promise((n,o)=>{e.toBlob(a=>{a?n(a):o(new Error(`Canvas export returned null for ${t}`))},t,r)})}function In(){return new Promise(e=>{typeof requestAnimationFrame=="function"?requestAnimationFrame(()=>e()):setTimeout(e,0)})}async function On(e,t,r){let n=Tt(t.bgTransform??e.artConfig??e.forge?.bgTransform),o=t.assetWebpQuality??.92,{img:a,cleanup:i,adobeRgbSource:s}=await Na(e,t,r),c,l;try{c=Pa(a,n,U,z),s&&Ma(c),l=c.toDataURL("image/png")}finally{i()}let f=await Mt(c,"image/webp",o),d;if((e.cardType?.reference??"").trim().toUpperCase()==="HERO"){let u=$a(c);d=await Mt(u,"image/webp",o)}return{assetDataUrl:l,assetWebp:f,...d?{heroWebp:d}:{}}}async function Dn(e,t,r,n,o,a){let i=De(e,t),s=Ue[i].blackBleed,c=a.sdWebpQuality??.9,l=a.hdJpgQuality??.95,f=document.createElement("div");f.style.cssText=`position:fixed;left:-99999px;top:0;width:${U}px;height:${z}px;overflow:hidden;pointer-events:none;z-index:-1;`;let d=document.createElement("style");d.textContent=we,f.appendChild(d);let u=Ce(e,{...a,locale:t,assetsBaseUrl:o,illustrationSource:r,bgTransform:{zoom:100,x:50,y:50,flipX:!1},qrNonce:a.qrNonce??!1});u.element.style.width=`${U}px`,u.element.style.height=`${z}px`,f.appendChild(u.element),document.body.appendChild(f);try{await u.ready,"fonts"in document&&document.fonts?.ready&&await document.fonts.ready,u.relayout(),await In(),u.relayout(),await In();let b=await Pn(u.element,{width:U,height:z,pixelRatio:1,fontEmbedCSS:n,cacheBust:!1}),x=await Mt(b,"image/webp",c),E=document.createElement("canvas");E.width=U,E.height=z;let C=E.getContext("2d");if(!C)throw new Error("2D canvas context unavailable");C.fillStyle=s?"#000000":"#ffffff",C.fillRect(0,0,U,z),C.drawImage(b,0,0,U,z);let B=await Mt(E,"image/jpeg",l);return{sdWebp:x,hdJpg:B}}finally{u.cleanup(),f.remove()}}async function Un(e,t={}){let r=(t.assetsBaseUrl??"/assets/card-renderer").replace(/\/+$/,""),n=oe(t.locale??e.forge?.lang);await rr(r);let o=await vn(r),{assetDataUrl:a,assetWebp:i,heroWebp:s}=await On(e,{...t,locale:n},r),{sdWebp:c,hdJpg:l}=await Dn(e,n,a,o,r,t);return{sdWebp:c,hdJpg:l,assetWebp:i,...s?{heroWebp:s}:{}}}async function Hn(e,t={}){let r=(t.assetsBaseUrl??"/assets/card-renderer").replace(/\/+$/,""),n=t.locales?.length?t.locales:La;await rr(r);let o=await vn(r),{assetDataUrl:a,assetWebp:i,heroWebp:s}=await On(e,{...t,locale:n[0]},r),c={},l={};for(let f of n){let{sdWebp:d,hdJpg:u}=await Dn(e,f,a,o,r,t);c[f]=d,l[f]=u}return{sd:c,hd:l,assetWebp:i,...s?{heroWebp:s}:{}}}var Ia="https://cards.alteredcore.org",va="/assets/card-renderer",Oa=16,mr=new Map,kt=new Map,pr=new Map;function hr(){if(typeof window>"u")return{};let e=window.AC_CDN_CONFIG,t=window.ALTERED_RENDER_CONFIG;return{...e?.cdnUrl?{cdnUrl:e.cdnUrl}:{},...e?.communityCdnUrl?{communityCdnUrl:e.communityCdnUrl}:{},...e?.cardsApiUrl?{cardsApiUrl:e.cardsApiUrl}:{},...t}}function gr(e,t){return(e&&e.trim()?e:t).replace(/\/+$/,"")}function Yn(e){if(Array.isArray(e))return e;if(e&&typeof e=="object"){let t=e;if(Array.isArray(t.cards))return t.cards;if(Array.isArray(t.items))return t.items;if(Array.isArray(t["hydra:member"]))return t["hydra:member"];let r=Object.values(t).filter(n=>!!(n&&typeof n=="object"&&"reference"in n));if(r.length>0)return r}return[]}async function Xn(e,t,r){let n=encodeURIComponent(t),o=[`${e}/api/cards/reference/${n}?locale=${r}`,`${e}/api/cards?reference=${n}&locale=${r}`];for(let a of o)try{let i=await fetch(a,{headers:{Accept:"application/json"}});if(!i.ok)continue;let s=await i.json();if(s&&typeof s=="object"&&"reference"in s)return s;let c=Yn(s),l=c.find(f=>f.reference===t)??c[0];if(l)return l}catch{}return null}async function Da(e,t,r){pr.delete(e);let n=kt.get(e)??[];if(kt.delete(e),n.length===0)return;let o=[...new Set(n.map(s=>s.ref))],a=new Map;try{let s=await fetch(`${t}/api/cards/batch?locale=${r}`,{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({references:o})});if(s.ok){let c=await s.json();for(let l of Yn(c))l?.reference&&a.set(l.reference,l)}}catch{}let i=o.filter(s=>!a.has(s));i.length>0&&await Promise.all(i.map(async s=>{a.set(s,await Xn(t,s,r))}));for(let s of n)s.resolve(a.get(s.ref)??null)}function qn(e,t={}){let r=hr(),n=gr(t.apiUrl??r.cardsApiUrl,Ia),o=oe(t.locale??r.locale),a=`${n}|${o}|${e}`,i=mr.get(a);if(i)return i;let l=((t.fetchMode??r.fetchMode??"batch")==="single"?Xn(n,e,o):new Promise((f,d)=>{let u=`${n}|${o}`,b=kt.get(u)??[];b.push({ref:e,resolve:f,reject:d}),kt.set(u,b),pr.has(u)||pr.set(u,setTimeout(()=>void Da(u,n,o),Oa))})).catch(f=>{throw mr.delete(a),f});return mr.set(a,l),l}var Ua=`
:host {
  display: inline-block;
  position: relative;
  width: 100%;
  aspect-ratio: 744 / 1039;
  vertical-align: top;
}

.ac-wc-loading {
  width: 100%;
  aspect-ratio: 744 / 1039;
  border-radius: 4.5% / 3.22%;
  background: linear-gradient(135deg, rgba(30, 30, 34, 0.9), rgba(45, 45, 52, 0.7));
}

.ac-wc-prebuilt {
  position: relative;
  width: 100%;
  aspect-ratio: 744 / 1039;
  container-type: inline-size;
  border-radius: 4.5% / 3.22%;
  overflow: hidden;
  background: #141414;
}

.ac-wc-prebuilt-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
`,xr=class extends HTMLElement{static get observedAttributes(){return["ref","locale","collection","mode","api-url","cdn-url","community-cdn-url","assets-url","fetch-mode","eager"]}_card=null;_handle=null;_renderSeq=0;_shadow;constructor(){super(),this._shadow=this.attachShadow({mode:"open"})}get ref(){return this.getAttribute("ref")??""}set ref(t){this.setAttribute("ref",t)}get locale(){return oe(this.getAttribute("locale")??hr().locale)}set locale(t){this.setAttribute("locale",t)}get mode(){return(this.getAttribute("mode")??"").trim().toLowerCase()}set mode(t){this.setAttribute("mode",t)}get card(){return this._card}set card(t){this._card=t,this.isConnected&&this.render()}connectedCallback(){this.render()}disconnectedCallback(){this.disposeHandle()}attributeChangedCallback(){this.isConnected&&this.render()}disposeHandle(){this._handle&&(this._handle.cleanup(),this._handle=null)}ensureShadowStyles(t){if(At(document,t),!this._shadow.querySelector("style[data-ac-wc]")){let r=document.createElement("style");r.setAttribute("data-ac-wc","true"),r.textContent=`${Ve(t)}
${we}
${Ua}`,this._shadow.appendChild(r)}}clearShadowContent(){for(let t of[...this._shadow.childNodes])t instanceof HTMLStyleElement&&t.hasAttribute("data-ac-wc")||this._shadow.removeChild(t)}markReady(t=""){if(this.dataset.ready="true",!this.querySelector("canvas[data-ac-ready]")){let r=document.createElement("canvas");r.width=744,r.height=1039,r.hidden=!0,r.setAttribute("aria-hidden","true"),r.dataset.acReady="true",this.appendChild(r)}this.dispatchEvent(new CustomEvent("card-rendered",{detail:{reference:this.ref,frameType:t},bubbles:!0}))}renderQrCodeOnly(t,r,n,o){let a=document.createElement("div");a.className="ac-wc-prebuilt";let i=document.createElement("img");i.className="ac-wc-prebuilt-img",i.alt=q(t.name,r)||t.reference,i.crossOrigin="anonymous",this.hasAttribute("eager")&&i.setAttribute("fetchpriority","high");let s=(t.hasCommunityImages?zt(t.reference,{locale:r,cdnUrl:n,communityCdnUrl:o,hasCommunityImages:!0,imageVersion:t.imageVersion}):q(t.imagePath,r))||zt(t.reference,{locale:r,cdnUrl:n,communityCdnUrl:o,hasCommunityImages:t.hasCommunityImages,imageVersion:t.imageVersion}),c=be(t),l=_t(t.reference,c,!1),{size:f,path:d}=yt(l),u=document.createElement("div");u.className="ac-card-qr",u.innerHTML=`<svg viewBox="0 0 ${f} ${f}" xmlns="http://www.w3.org/2000/svg"><path d="${d}" fill="#000000"/></svg>`;let b=()=>this.markReady("qrcode");i.addEventListener("load",b,{once:!0}),i.addEventListener("error",b,{once:!0}),i.src=s,a.appendChild(i),a.appendChild(u),this.clearShadowContent(),this._shadow.appendChild(a)}async render(){let t=++this._renderSeq,r=hr(),n=gr(this.getAttribute("assets-url")??r.assetsBaseUrl,va),o=gr(this.getAttribute("cdn-url")??r.cdnUrl,ut),a=this.getAttribute("community-cdn-url")??r.communityCdnUrl,i=this.getAttribute("api-url")??r.cardsApiUrl,s=this.locale;this.ensureShadowStyles(n),delete this.dataset.ready,this.disposeHandle();let c=this._card,l=this.ref.trim();if(!c||l&&c.reference!==l){if(!l){this.clearShadowContent();return}this.clearShadowContent();let d=document.createElement("div");if(d.className="ac-wc-loading",this._shadow.appendChild(d),c=await qn(l,{apiUrl:i,locale:s,fetchMode:this.getAttribute("fetch-mode")??void 0}),t!==this._renderSeq||!this.isConnected)return;c||(c={reference:l})}if(this.mode==="qrcode"){this.renderQrCodeOnly(c,s,o,a);return}let f=Ce(c,{locale:s,assetsBaseUrl:n,cdnUrl:o,communityCdnUrl:a,eager:this.hasAttribute("eager")});if(t!==this._renderSeq||!this.isConnected){f.cleanup();return}this._handle=f,this.clearShadowContent(),this._shadow.appendChild(f.element),await f.ready,!(t!==this._renderSeq||!this.isConnected)&&this.markReady(f.element.dataset.frameType??"")}};function br(e="altered-card"){typeof customElements<"u"&&!customElements.get(e)&&customElements.define(e,xr)}var zn={version:"1.0.0",init(e={}){typeof window<"u"&&(window.ALTERED_RENDER_CONFIG={...window.ALTERED_RENDER_CONFIG,...e}),br()},render(e,t={}){return Ce(e,t)},mount(e,t,r={}){let n=Ce(t,r);return e.replaceChildren(n.element),n},async mountFromApi(e,t,r={}){let n=await qn(t,{apiUrl:r.apiUrl,locale:r.locale})??{reference:t},o=Ce(n,r);return e.replaceChildren(o.element),o},exportImages(e,t={}){return Un(e,t)},exportLocales(e,t={}){return Hn(e,t)},DEFAULT_ART_CONFIG:Cr,communitySetLogoUrl:ht,isAdobeRgbCdnSet:dt,pickCanonicalCommon:yr,toCardRenderDataFromApi:_r};typeof window<"u"&&(window.AlteredRender=zn,br());})();
