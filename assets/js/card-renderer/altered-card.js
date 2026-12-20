"use strict";(()=>{var me={zoom:100,x:50,y:50,flipX:!1};var yr=me;function Er(e,t){let r=(e??[]).filter(o=>o&&o.rarityReference==="C");if(r.length===0)return null;let n=t?.setReference??"";if(n){let o=r.find(a=>a.setReference===n&&a.productReference==="B"&&!a.reprintOf)??r.find(a=>a.setReference===n);if(o)return o}return r.find(o=>o.productReference==="B"&&!o.reprintOf)??r[0]??null}function Rr(e,t,r,n){let o=e?.family??{},a=e?.print,i=(t?.cardTypes??[]).find(f=>f.reference===o.cardTypeReference),s=new Map((t?.cardSubTypes??[]).map(f=>[f.reference,f])),c=e?.artist?.nickName??"";return{reference:a?.reference??"",name:o.name??{},faction:{code:a?.factionReference??""},cardType:{reference:o.cardTypeReference??"",...i?.name?{name:i.name}:{}},cardSubTypes:(o.subTypes??[]).map(f=>{let l=s.get(f);return l?.name?{reference:f,name:l.name}:{reference:f}}),cardRarity:{reference:a?.rarityReference??"C"},mainCost:a?.mainCost??null,recallCost:a?.recallCost??null,forestPower:a?.forestPower??null,mountainPower:a?.mountainPower??null,oceanPower:a?.oceanPower??null,reserve:a?.reserve??null,permanent:a?.permanent??null,mainEffect:e?.mainEffect??{},echoEffect:e?.echoEffect??{},flavorText:o.flavorText??{},collectorNumberFormatted:a?.collectorNumberFormatted??null,artists:c?[{name:c}]:[],hasCommunityImages:a?.hasCommunityImages,imageVersion:a?.imageVersion,artConfig:n??a?.artConfig??null,set:r?{reference:r.reference,name:r.name,hasLogo:r.hasLogo,logoVersion:r.logoVersion,logoExtension:r.logoExtension??void 0}:{reference:a?.setReference??""}}}var ht="https://cdn.alteredcore.org",Qn=["en","fr","es","de","it"],Tr=new Set(["CORE","COREKS","ALIZE","BISE","CYCLONE","EOLE"]),Zn=/(?:^|\/)(?:illustrations|cards\/assets)\/([A-Z0-9]+)\/[^/?#]+\.webp(?:[?#]|$)/i;function pt(e){return!!(e&&Tr.has(e.trim().toUpperCase()))}function He(e){if(!e||/^data:|^blob:/i.test(e)||/\/community\//i.test(e))return!1;let t=Zn.exec(e);return t?Tr.has(t[1].toUpperCase()):!1}var Jn={en:"en_US",fr:"fr_FR",es:"es_ES",de:"de_DE",it:"it_IT"};function se(e){let t=(e??"en").trim().toLowerCase().slice(0,2);return Qn.includes(t)?t:"en"}function q(e,t="en"){if(e==null)return"";if(typeof e=="string")return e;let r=se(t),n=Jn[r];return e[r]||e[n]||e.en||e.en_US||Object.values(e).find(o=>typeof o=="string"&&o.length>0)||""}var Ar=/^((?:ALT|FAN)_([A-Z0-9]+)_[A-Z]+_[A-Z]{2}_\d+)_U(?:_\d+)?$/i;function he(e){return e.trim().split("_")[1]??""}function Br(e){return e.trim().split("_")[3]??""}function gt(e){return e.trim().toUpperCase().startsWith("FAN_")}function eo(e){return Ar.test(e.trim())}function to(e){return Ar.exec(e.trim())?.[1]??null}function ro(e){return e.trim().replace(/_U_\d+$/i,"_U")}function Fr(e){switch(/_([CRUE])\d*(?:_\d+)?$/i.exec(e.trim())?.[1]?.toUpperCase()){case"R":return"RARE";case"U":return"UNIQUE";case"E":return"EXALTED";default:return"COMMON"}}function qt(e,t){let r=typeof t=="number"&&Number.isFinite(t)&&t>0?Math.floor(t):0;return r>0?`${e}?v=${r}`:e}function Lr(e){return(e?.trim()||ht).replace(/\/+$/,"")}function zt(e={}){return(e.communityCdnUrl?.trim()||e.cdnUrl?.trim()||ht).replace(/\/+$/,"")}function Ae(e){let t=e.trim();return!t||t==="."||t===".."?null:encodeURIComponent(t)}function Kt(e,t={}){let r=e.trim().toUpperCase(),n=Ae(se(t.locale)),o=Ae(he(r)),a=Ae(r);if(!n||!o||!a)return"";if(gt(r)||t.hasCommunityImages){let s=zt(t);return qt(`${s}/community/cards/${n}/${o}/${a}.webp`,t.imageVersion)}return`${Lr(t.cdnUrl)}/cards/${n}/${o}/${a}.webp`}function bt(e,t="T1",r={}){let n=(e.reference??"").trim(),o=(e.set?.reference||he(n)).trim(),a=gt(n),i=a||(r.hasCommunityImages??e.hasCommunityImages??!1),s=r.imageVersion??e.imageVersion??0,c=zt(r),f=Lr(r.cdnUrl),l=[];if(i&&n&&o){let u=ro(n).toUpperCase(),b=Ae(o.toUpperCase()),p=Ae(u);b&&p&&l.push(qt(`${c}/community/cards/assets/${b}/${p}.webp`,s))}if(!a){if(eo(n)){let u=to(n);if(u&&o){let b=u.toUpperCase(),p=o.toUpperCase();l.push(`${f}/illustrations/${p}/${b}_U_FRAMELESS_${t}.webp`),p==="COREKS"&&l.push(`${f}/illustrations/CORE/${b.replace("_COREKS_","_CORE_")}_U_FRAMELESS_${t}.webp`),t!=="T1"&&l.push(`${f}/illustrations/${p}/${b}_U_FRAMELESS_T1.webp`),l.push(`${f}/cards/assets/${p}/${b}_U.webp`)}}else if(n&&o){let u=n.toUpperCase(),b=o.toUpperCase(),p=u.split("_"),T=p.length>=6?`${p.slice(0,5).join("_")}_${p[5].charAt(0)}`:u;if(l.push(`${f}/illustrations/${b}/${T}_FRAMELESS_${t}.webp`),b==="COREKS"){let C=T.replace("_COREKS_","_CORE_");l.push(`${f}/illustrations/CORE/${C}_FRAMELESS_${t}.webp`)}if(t!=="T1"&&(l.push(`${f}/illustrations/${b}/${T}_FRAMELESS_T1.webp`),b==="COREKS")){let C=T.replace("_COREKS_","_CORE_");l.push(`${f}/illustrations/CORE/${C}_FRAMELESS_T1.webp`)}l.push(`${f}/cards/assets/${b}/${u}.webp`)}}if(Array.isArray(e.assets))for(let u of e.assets)typeof u=="string"&&u.length>0&&!l.includes(u)&&l.push(u);let d=q(e.imagePath,r.locale);return d&&!l.includes(d)&&l.push(d),[...new Set(l)]}function xt(e,t={}){let r=e?.reference?.trim().toUpperCase(),n=t.setHasLogo??e?.hasLogo??!1;if(!r||!n)return null;let o=Ae(r);if(!o)return null;let i=(t.setLogoExtension?.trim()||e?.logoExtension?.trim()||"svg").replace(/^\./,"").toLowerCase()||"svg",s=t.setLogoVersion??e?.logoVersion??0,c=zt(t);return qt(`${c}/community/assets/logos/${o}.${i}`,s)}var no={R:{glyph:"\uE024",scale:1,title:"Reserve"},J:{glyph:"\uE026",scale:.88,title:"Play"},H:{glyph:"\uE023",scale:.96,title:"Hand"},T:{glyph:"\uE027",scale:.98,title:"Exhaust"},D:{glyph:"\uE029",scale:1.12,title:"Discard from Reserve"},O:{glyph:"\uE02D",scale:.96,title:"Ocean"},M:{glyph:"\uE025",scale:.96,title:"Mountain"},V:{glyph:"\uE037",scale:.96,title:"Forest"},I:{glyph:"\uE02F",scale:.96,title:"Initiative"}},Mr="\uE02E",Sr={0:"\uE022",1:"\uE01B",2:"\uE01A",3:"\uE019",4:"\uE020",5:"\uE01C",6:"\uE01E",7:"\uE01D",8:"\uE01F",9:"\uE021",X:"\uE02C"},oo=.87,ao=/\[\[(.*?)\]\]|\[\]|\[(.*?)\]|\{([A-Za-z0-9])\}|[()#]/g,so=new Set(["fleeting","fleeting_char","fleeting_cha_p","anchored","anchored_fs","anchored_cha_p","asleep","asleep_cha_p","fugace","fugaces","ancr\xE9","ancr\xE9e","ancr\xE9s","ancr\xE9es","endormi","endormie","endormis","endormies","fugacidad","anclaje","sue\xF1o","verg\xE4nglich","verg\xE4ngliche","verankert","schlafend","fugaci","ancorato","dormiente"]);function io(e){return so.has(e.trim().normalize("NFC").toLowerCase())}var co=36,lo=55,fo=/^\s*#?\[{1,2}(?:Completed|Accomplie|Completada|Vollbracht|Eseguita)\]{1,2}/i;function Vt(e){return e.replace(/#/g,"").replace(/\{[A-Za-z0-9]\}/g,"X").replace(/\[\]/g,"").replace(/\r?\n| {2,}/g," ").trim().length}function Xe(e){if(!e?.trim())return{main:"",completed:""};let t=e.split(/  |\r?\n/),r=t.findIndex(n=>fo.test(n));return r===-1?{main:e,completed:""}:{main:t.slice(0,r).join(`
`).trim(),completed:t.slice(r).join(`
`).trim()}}function Be(e){if(!e?.trim())return[];let t=(e.match(/#/g)??[]).length,r=t>=2&&t%2===0,n=!1;return e.split(/  |\r?\n/).map(o=>{let a=mo(o,n,r);return n=a.gold,a.parts}).filter(o=>o.some(a=>a.kind!=="text"||a.text.trim().length>0))}function uo(e){let t=new Map,r=0,n=-1;for(let o=0;o<e.length;o++){let a=e[o];if(a==="(")r===0&&(n=o),r++;else if(a===")"&&r>0&&(r--,r===0&&n!==-1)){let i=e.slice(n+1,o).replace(/#/g,"").replace(/\[\]/g," ").replace(/\[|\]/g,"").replace(/\{[A-Za-z0-9]\}/g,"X").trim();(/\s/.test(i)||i.length>=12)&&t.set(n,o),n=-1}}return t}function mo(e,t=!1,r=!1){let n=[],o=uo(e),a=0,i=-1,s=r?t:!1,c=(l,d={})=>{if(!l)return;let u=i!==-1,b={...d,...a>0||u?{italic:!0}:{},...u?{reminder:!0}:{},...s?{gold:!0}:{}},p=n[n.length-1];p?.kind==="text"&&ho(p,b)?p.text+=l:n.push({kind:"text",text:l,...b})},f=0;for(let l of e.matchAll(ao)){let d=l.index??0;c(e.slice(f,d)),f=d+l[0].length;let[u,b,p,T]=l,C=i!==-1;if(b!==void 0)c(b,{bold:!0,underline:!0});else if(u==="[]")c(" ");else if(p!==void 0)c(p,io(p)?{bold:!0,underline:!0}:{bold:!0});else if(u==="#")s?s=!1:r||e.indexOf("#",f)!==-1?s=!0:c("#");else if(T!==void 0){let B=T.toUpperCase(),L=no[B];L?n.push({kind:"icon",...L,...s?{gold:!0}:{},...C?{reminder:!0}:{}}):Sr[B]?n.push({kind:"number",glyph:Sr[B],text:B,...s?{gold:!0}:{},...C?{reminder:!0}:{}}):c(T,{bold:!0})}else if(u==="("){let B=o.get(d);B!==void 0?(i=B,a++,c("(")):(c("("),a++)}else i===d?(c(")"),a=Math.max(0,a-1),i=-1):(a=Math.max(0,a-1),c(")"))}return c(e.slice(f)),{parts:n,gold:r?s:!1}}function ho(e,t){return!!e.bold==!!t.bold&&!!e.italic==!!t.italic&&!!e.underline==!!t.underline&&!!e.gold==!!t.gold&&!!e.reminder==!!t.reminder}var po={"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"};function Ye(e){return e.replace(/[&<>"']/g,t=>po[t])}function go(e){let t=e[0];return t?.kind==="text"&&/^\s*•/.test(t.text)}function wt(e){return e.map(t=>`<span class="${go(t)?"ac-card-line is-bullet":"ac-card-line"}">${t.map(bo).join("")}</span>`).join("")}function bo(e){if(e.kind==="icon"){let r=Ye(e.title),n=["glyph",e.reminder&&"rem",e.gold&&"gold"].filter(Boolean).join(" "),o=e.reminder?+(e.scale*oo).toFixed(3):e.scale;return`<span class="${n}" role="img" style="font-size:${o}em" aria-label="${r}" title="${r}">${Ye(e.glyph)}</span>`}if(e.kind==="number")return`<span class="${["num",e.reminder&&"rem",e.gold&&"gold"].filter(Boolean).join(" ")}" role="img" aria-label="${Ye(e.text)}">${Ye(e.glyph)}</span>`;let t=[e.bold&&"b",e.italic&&"i",e.reminder&&"rem",e.underline&&"u",e.gold&&"gold"].filter(Boolean).join(" ");return`<span${t?` class="${t}"`:""}>${Ye(e.text)}</span>`}function jt(e){return e.reduce((r,n)=>r+n.reduce((o,a)=>o+(a.kind==="text"?a.text.length:1),0),0)+Math.max(0,e.length-1)}function qe(e,t="en"){return e?(Array.isArray(e)?e:[e]).map(n=>q(n,t)).filter(Boolean).join("  "):""}function Wt(e,t,r){return r.reduce((n,[o,a])=>e>=o?a:n,t)}function kr(e,t=1,r=31,n=!1){if(n){let i=e+Math.max(0,t-1)*18,s=Wt(i,29,[[95,26],[135,24],[175,22],[220,20],[270,18]]);return Math.min(r,s)}let o=e+Math.max(0,t-3)*co,a=Wt(o,31,[[210,28],[290,26],[370,24],[460,21],[560,19],[680,17]]);return Math.min(r,a)}function Nr(e,t=1){let r=e+Math.max(0,t-2)*lo;return Wt(r,25,[[120,22],[180,19],[250,16],[330,14]])}var U=744,z=1039,$r=["AX","BR","LY","MU","OR","YZ","NE"],Dr=/_(?:OR_85|BR_105|AX_130)_C(?:_\d+)?$/i,xo=4,Pr={axiom:"AX",ax:"AX",bravos:"BR",br:"BR",lyra:"LY",ly:"LY",muna:"MU",mu:"MU",ordis:"OR",or:"OR",yzmir:"YZ",yz:"YZ","no faction":"NE",neutral:"NE",neutre:"NE",ne:"NE"},wo={AX:"Axiom",BR:"Bravos",LY:"Lyra",MU:"Muna",OR:"Ordis",YZ:"Yzmir",NE:""},Ur=new Set(["ALIZE","BISE","CORE","COREKS","CYCLONE","DUSTER","EOLE","FUGUE"]),Ir={landmark:{en:"(Play me in your Landmarks. I can't gain Fleeting.)",fr:"(Jouez-moi dans vos Rep\xE8res. Je ne peux pas gagner Fugace.)",es:"(Ju\xE9game en tus hitos. No puedo ganar Fugacidad.)",de:"(Spiele mich in deinen Wahrzeichen-Bereich. Ich kann nicht Verg\xE4nglich erhalten.)",it:"(Giocami nei tuoi Fulcri. Non posso ottenere Fugace.)"},expedition:{en:"(Play me in one of your Expeditions. If my Expedition moves forward, I go to Reserve at Rest.)",fr:"(Jouez-moi dans l'une de vos Exp\xE9ditions. Si mon Exp\xE9dition avance, je vais en R\xE9serve au Repos.)",es:"(Ju\xE9game en una de tus expediciones. Si mi expedici\xF3n avanza, voy a la reserva agotado.)",de:"(Spiele mich in eine deiner Expeditionen. Wenn meine Expedition vorr\xFCckt, gehe ich ersch\xF6pft in die Reserve.)",it:"(Giocami in una delle tue spedizioni. Se la mia spedizione avanza, vado nella Riserva esaurito.)"},feat:{en:"(Play me in your Landmarks. I can't gain Fleeting. Complete me to unlock my last effect.)",fr:"(Jouez-moi dans vos Rep\xE8res. Je ne peux pas gagner Fugace. Accomplissez-moi pour d\xE9bloquer mon dernier effet.)",es:"(Ju\xE9game en tus hitos. No puedo ganar Fugacidad. Compl\xE9tame para desbloquear mi \xFAltimo efecto.)",de:"(Spiele mich in deinen Wahrzeichen-Bereich. Ich kann nicht Verg\xE4nglich erhalten. Vollbringe mich, um meinen letzten Effekt freizuschalten.)",it:"(Giocami nei tuoi Fulcri. Non posso ottenere Fugace. Eseguimi per sbloccare il mio ultimo effetto.)"},token_landmark:{en:"(I'm created in Landmarks by other cards. If I would go anywhere else, remove me from the game.)",fr:"(Je suis cr\xE9\xE9 dans les Rep\xE8res par d'autres cartes. Si je vais dans une autre zone, retirez-moi du jeu.)",es:"(Soy creado en los hitos por otras cartas. Si fuera a ir a cualquier otra zona, ret\xEDrame del juego.)",de:"(Ich werde von anderen Karten im Wahrzeichen-Bereich erschaffen. Falls ich woanders hingehen w\xFCrde, entferne mich aus dem Spiel.)",it:"(Vengo creato nei Fulcri da altre carte. Se dovessi andare altrove, rimuovimi dal gioco.)"}};function Hr(e,t){return Ir[e][t]??Ir[e].en}var vr={en:{reserve:"RESERVE",landmarks:"LANDMARKS"},fr:{reserve:"R\xC9SERVE",landmarks:"REP\xC8RES"},es:{reserve:"RESERVA",landmarks:"HITOS"},de:{reserve:"RESERVE",landmarks:"WAHRZEICHEN"},it:{reserve:"RISERVA",landmarks:"FULCRI"}};function Yr(e){return vr[e]??vr.en}function Ct(e){let t=e.faction?.code?.trim().toUpperCase();if(t&&$r.includes(t))return t;let r=e.faction?.name?.trim().toLowerCase();if(r&&Pr[r])return Pr[r];let n=Br(e.reference??"").toUpperCase();return $r.includes(n)?n:"AX"}function Ce(e){let t=(e.cardRarity?.reference??e.rarity?.reference??Fr(e.reference??"")).trim().toUpperCase();return t==="RARE"||t==="R"||t==="R1"||t==="R2"?"RARE":t==="EXALTED"||t==="E"?"EXALTED":t==="UNIQUE"||t==="U"?"UNIQUE":"COMMON"}function Fe(e){return(e.cardType?.reference??"").trim().toUpperCase()}function Xr(e,t){let r=t.toUpperCase();return(e.cardSubTypes??[]).some(n=>(n.reference??"").trim().toUpperCase()===r)}function Co(e){return/_R2(?:_|$)/i.test(e.trim())}function qr(e){let t=Fe(e);return(t==="PERMANENT"||t==="LANDMARK_PERMANENT")&&Xr(e,"FEAT")}function Gt(e){let t=Fe(e);return t==="EXPEDITION_PERMANENT"||(t==="PERMANENT"||t==="LANDMARK_PERMANENT")&&Xr(e,"EXPEDITION")}function Or(e){let t=Fe(e);return!Gt(e)&&!qr(e)&&(t==="PERMANENT"||t==="LANDMARK_PERMANENT")}function _o(e){return Fe(e)==="TOKEN"&&typeof e.recallCost=="number"&&Number.isFinite(e.recallCost)&&e.recallCost>0}function ze(e,t="en"){let r=e.forge?.frameType;if(r&&r in Ke)return r;let n=Fe(e),o=Ct(e),a=Ce(e),i=q(e.mainEffect,t),s=Vt(i),c=Be(i).length,f=qe(e.echoEffect,t).trim().length>0,l=s>=200||c>=xo,d=f?l?2:1:l?4:3,u=s>=155||c>=3,b=f?u?2:1:u?4:3;if(n==="HERO")return"hero_c_1";if(n==="TOKEN_LANDMARK_PERMANENT")return o==="NE"?"tok_ne_perm":"tok_perm";if(n==="TOKEN_MANA")return"tok_mana";if(n==="TOKEN"){if(_o(e))return s>=70||c>=2?"tok_recall_2":"tok_recall_1";let T=s>=100||c>=3;return o==="NE"?T?"tok_ne_2":"tok_ne_1":T?"tok_c_2":"tok_c_1"}if(a==="UNIQUE")return`char_u_${d}`;if(qr(e)){let T=Xe(i),C=Vt(T.main),B=Be(T.main).length,L=C>=135||B>=3?2:1;return a==="EXALTED"?`feat_e_${L}`:a==="RARE"?Co(e.reference??"")?`feat_r_oof_${L}`:`feat_r_${L}`:`feat_c_${L}`}if(a==="EXALTED")return Or(e)?o==="AX"||o==="OR"?`perm_e_${b}`:`perm_r_${b}`:Gt(e)?`expperm_r_${b}`:n==="SPELL"?`spell_e_${d}`:`char_e_${d}`;let p=a==="RARE"?"r":"c";return Gt(e)?`expperm_${p}_${b}`:Or(e)?`perm_${p}_${b}`:n==="SPELL"?`spell_${p}_${d}`:`char_${p}_${d}`}function _t(e){return e.startsWith("tok_")?"T1":e.endsWith("_2")?"T2":e.endsWith("_3")?"T3":e.endsWith("_4")?"T4":"T1"}var Ke={char_c_1:{category:"character",blackBleed:!0,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},char_c_2:{category:"character",blackBleed:!0,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:53.6,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},char_c_3:{category:"character",blackBleed:!0,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},char_c_4:{category:"character",blackBleed:!0,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.3,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},char_r_1:{category:"character",blackBleed:!1,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},char_r_2:{category:"character",blackBleed:!1,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:53.6,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},char_r_3:{category:"character",blackBleed:!1,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},char_r_4:{category:"character",blackBleed:!1,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.3,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},char_u_1:{category:"character",blackBleed:!1,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.1,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},char_u_2:{category:"character",blackBleed:!1,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:53,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},char_u_3:{category:"character",blackBleed:!1,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.5,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},char_u_4:{category:"character",blackBleed:!1,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:62.7,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},char_e_1:{category:"character",blackBleed:!1,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.4,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},char_e_2:{category:"character",blackBleed:!1,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:53.8,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},char_e_3:{category:"character",blackBleed:!1,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.1,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},char_e_4:{category:"character",blackBleed:!1,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.6,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},perm_c_1:{category:"landpermanent",blackBleed:!0,cardNameY:51.2,cardTypeY:55.45,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:68.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},perm_c_2:{category:"landpermanent",blackBleed:!0,cardNameY:43.9,cardTypeY:48.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:61.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},perm_c_3:{category:"landpermanent",blackBleed:!0,cardNameY:58.1,cardTypeY:62.3,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},perm_c_4:{category:"landpermanent",blackBleed:!0,cardNameY:51.2,cardTypeY:55.45,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27},perm_r_1:{category:"landpermanent",blackBleed:!1,cardNameY:51.2,cardTypeY:55.45,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:68.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},perm_r_2:{category:"landpermanent",blackBleed:!1,cardNameY:43.9,cardTypeY:48.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:61.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},perm_r_3:{category:"landpermanent",blackBleed:!1,cardNameY:58.1,cardTypeY:62.3,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},perm_r_4:{category:"landpermanent",blackBleed:!1,cardNameY:51.2,cardTypeY:55.45,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27},perm_e_1:{category:"landpermanent",blackBleed:!1,cardNameY:58.1,cardTypeY:62.3,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.7,permanentTextColor:"#FFFFFF",permanentReminderKind:"landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,bakedFugueLogo:!0,maxEffectPx:27,compactNarrow:!0},perm_e_2:{category:"landpermanent",blackBleed:!1,cardNameY:51.2,cardTypeY:55.45,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#FFFFFF",permanentReminderKind:"landmark",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,bakedFugueLogo:!0,maxEffectPx:27},perm_e_3:{category:"landpermanent",blackBleed:!1,cardNameY:58.1,cardTypeY:62.3,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.7,permanentTextColor:"#FFFFFF",permanentReminderKind:"landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,bakedFugueLogo:!0,maxEffectPx:27,compactNarrow:!0},perm_e_4:{category:"landpermanent",blackBleed:!1,cardNameY:51.2,cardTypeY:55.45,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#FFFFFF",permanentReminderKind:"landmark",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,bakedFugueLogo:!0,maxEffectPx:27},expperm_c_1:{category:"exppermanent",blackBleed:!0,cardNameY:51.2,cardTypeY:55.45,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:68.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},expperm_c_2:{category:"exppermanent",blackBleed:!0,cardNameY:43.9,cardTypeY:48.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:61.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},expperm_c_3:{category:"exppermanent",blackBleed:!0,cardNameY:58.1,cardTypeY:62.3,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},expperm_c_4:{category:"exppermanent",blackBleed:!0,cardNameY:51.2,cardTypeY:55.45,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27},expperm_r_1:{category:"exppermanent",blackBleed:!1,cardNameY:51.2,cardTypeY:55.45,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:68.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},expperm_r_2:{category:"exppermanent",blackBleed:!1,cardNameY:43.9,cardTypeY:48.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:61.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},expperm_r_3:{category:"exppermanent",blackBleed:!1,cardNameY:58.1,cardTypeY:62.3,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},expperm_r_4:{category:"exppermanent",blackBleed:!1,cardNameY:51.2,cardTypeY:55.45,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27},feat_c_1:{category:"feat",blackBleed:!0,cardNameY:51.2,cardTypeY:55.45,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:68.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_c_2:{category:"feat",blackBleed:!0,cardNameY:43.9,cardTypeY:48.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:61.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_r_1:{category:"feat",blackBleed:!1,cardNameY:51.2,cardTypeY:55.45,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:68.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_r_2:{category:"feat",blackBleed:!1,cardNameY:43.9,cardTypeY:48.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:61.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_r_oof_1:{category:"feat",blackBleed:!1,cardNameY:51.2,cardTypeY:55.45,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:68.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_r_oof_2:{category:"feat",blackBleed:!1,cardNameY:43.9,cardTypeY:48.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:61.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_e_1:{category:"feat",blackBleed:!1,cardNameY:51.2,cardTypeY:55.45,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#FFFFFF",permanentReminderKind:"feat",effectsX:8,boxTop:68.9,boxBottom:81.7,effectsColor:"#FFFFFF",hasEchoBox:!0,maxEffectPx:27},feat_e_2:{category:"feat",blackBleed:!1,cardNameY:43.9,cardTypeY:48.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#FFFFFF",permanentReminderKind:"feat",effectsX:8,boxTop:61.9,boxBottom:81.7,effectsColor:"#FFFFFF",hasEchoBox:!0,maxEffectPx:27},spell_c_1:{category:"spell",blackBleed:!0,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},spell_c_2:{category:"spell",blackBleed:!0,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:53.6,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},spell_c_3:{category:"spell",blackBleed:!0,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},spell_c_4:{category:"spell",blackBleed:!0,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},spell_r_1:{category:"spell",blackBleed:!1,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},spell_r_2:{category:"spell",blackBleed:!1,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:53.6,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},spell_r_3:{category:"spell",blackBleed:!1,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},spell_r_4:{category:"spell",blackBleed:!1,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},spell_e_1:{category:"spell",blackBleed:!1,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.4,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},spell_e_2:{category:"spell",blackBleed:!1,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:53.8,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},spell_e_3:{category:"spell",blackBleed:!1,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:69.1,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},spell_e_4:{category:"spell",blackBleed:!1,cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.6,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},hero_c_1:{category:"hero",blackBleed:!1,cardNameY:8.75,cardTypeY:13.35,showMainCost:!1,showRecallCost:!1,showBiomes:!1,showHeroStats:!0,effectsX:8,boxTop:68.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},tok_c_1:{category:"token",blackBleed:!0,cardNameY:7.95,cardTypeY:12.1,showMainCost:!1,showRecallCost:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:80.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},tok_c_2:{category:"token",blackBleed:!0,cardNameY:7.95,cardTypeY:12.1,showMainCost:!1,showRecallCost:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},tok_recall_1:{category:"token",blackBleed:!0,cardNameY:7.95,cardTypeY:12.1,showMainCost:!1,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:80.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},tok_recall_2:{category:"token",blackBleed:!0,cardNameY:7.95,cardTypeY:12.1,showMainCost:!1,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},tok_perm:{category:"token",blackBleed:!0,cardNameY:58.1,cardTypeY:62.3,showMainCost:!1,showRecallCost:!1,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"token_landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},tok_ne_1:{category:"token",blackBleed:!0,cardNameY:7.95,cardTypeY:12.1,showMainCost:!1,showRecallCost:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:80.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},tok_ne_2:{category:"token",blackBleed:!0,cardNameY:7.95,cardTypeY:12.1,showMainCost:!1,showRecallCost:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},tok_mana:{category:"token",blackBleed:!0,cardNameY:7.95,cardTypeY:12.1,showMainCost:!1,showRecallCost:!1,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:80.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},tok_ne_perm:{category:"token",blackBleed:!0,cardNameY:58.1,cardTypeY:62.3,showMainCost:!1,showRecallCost:!1,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"token_landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0}};function zr(e,t){if(t==="tok_mana")return"frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_MANA.png";if(e==="NE"){if(t==="tok_ne_perm"||t==="tok_perm")return"frames/OFFICIAL/NE/ALT_NE_FRAME_TOKEN-PERMANENT.png";if(t==="tok_ne_2"||t==="tok_c_2")return"frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_T3.png";if(t.startsWith("tok_"))return"frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_T0.png";e="AX"}let r=e,n=t.slice(-1);return t.startsWith("char_c_")?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_CHARACTER_T${n}.png`:t.startsWith("char_r_")?`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_CHARACTER_T${n}.png`:t.startsWith("char_u_")?`frames/OFFICIAL/${r}/ALT_${r}_U_FRAME_CHARACTER_T${n}.png`:t.startsWith("char_e_")?`frames/OFFICIAL/${r}/ALT_${r}_E_FRAME_EXALTED_CHARACTER_T${n}.png`:t.startsWith("perm_c_")?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_PERMANENT_T${n}.png`:t.startsWith("perm_r_")?`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_PERMANENT_T${n}.png`:t.startsWith("perm_e_")?r==="AX"||r==="OR"?`frames/OFFICIAL/${r}/ALT_${r}_E_FRAME_EXALTED_PERMANENT_T${n}.png`:`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_PERMANENT_T${n}.png`:t.startsWith("expperm_c_")?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_PERMANENT_T${n}.png`:t.startsWith("expperm_r_")?`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_PERMANENT_T${n}.png`:t==="feat_c_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_C_T1.png`:t==="feat_c_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_C_T2.png`:t==="feat_r_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_R_T1.png`:t==="feat_r_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_R_T2.png`:t==="feat_r_oof_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_R_F${r}_T1.png`:t==="feat_r_oof_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_R_F${r}_T2.png`:t==="feat_e_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_E_T1.png`:t==="feat_e_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_E_T2.png`:t.startsWith("spell_c_")?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_SPELL_T${n}.png`:t.startsWith("spell_r_")?`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_SPELL_T${n}.png`:t.startsWith("spell_e_")?`frames/OFFICIAL/${r}/ALT_${r}_E_FRAME_EXALTED_SPELL_T${n}.png`:t==="hero_c_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_HERO.png`:t==="tok_c_1"||t==="tok_ne_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_TOKEN_T0.png`:t==="tok_c_2"||t==="tok_ne_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_TOKEN_T3.png`:t==="tok_recall_1"?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_TOKEN_RECALL_T0.png`:t==="tok_recall_2"?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_TOKEN_RECALL_T3.png`:t==="tok_perm"||t==="tok_ne_perm"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_TOKEN-PERMANENT.png`:`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_CHARACTER_T1.png`}function Kr(e){let t=e.filter(a=>a>0),r=Math.max(...e),n=t.length?Math.min(...t):null,o=e.every(a=>a>0);return e.map(a=>a===0?"zero":a===r&&e.filter(i=>i===r).length===1&&t.length>=2?"best":a===n&&t.filter(i=>i===n).length===1&&o?"small":"normal")}var Wr={zero:"ZERO",small:"SMALL",normal:"MID",best:"BIG"},yt=[{key:"forest",file:"FOREST",row:"f",label:"Forest"},{key:"mountain",file:"MOUNTAIN",row:"m",label:"Mountain"},{key:"ocean",file:"OCEAN",row:"o",label:"Ocean"}];function Vr(e,t){let r=e.collectorNumberFormatedId??e.collectorNumberFormatted;if(r){let s=t?.trim().toUpperCase().slice(0,2);return s&&/^(EN|FR|ES|DE|IT)$/.test(s)&&/-(?:EN|FR|ES|DE|IT)$/i.test(r)?r.replace(/-(?:EN|FR|ES|DE|IT)$/i,`-${s}`):r}let n=e.reference??"",o=n.split("_"),a=o.length>=6?o.slice(3).join("-"):n,i=e.set?.code??"";return i?`${i}-${a}`:a}function jr(e,t="en"){let r=q(e.cardType?.name,t),n=(e.cardSubTypes??[]).map(o=>q(o.name,t)).filter(Boolean).join(", ");if(n)return`${r} - ${n}`;if(Fe(e)==="HERO"&&r){let o=e.faction?.name?.trim()||wo[Ct(e)];if(o&&!r.toLowerCase().includes(o.toLowerCase())){let a=t.trim().toLowerCase().slice(0,2);return a==="en"?`${o} ${r}`:a==="de"?`${o}-${r}`:`${r} ${o}`}}return r}function Gr(e){if(e.artists?.length){let t=e.artists.map(r=>r.name||r.nickName||"").filter(Boolean);if(t.length)return t.join(" - ")}return typeof e.artist=="string"?e.artist:e.artist&&typeof e.artist=="object"?e.artist.name??e.artist.nickName??"":""}var Le=function(e,t){let o=e,a=We[t],i=null,s=0,c=null,f=[],l={},d=function(h,w){s=o*4+17,i=(function(m){let x=new Array(m);for(let g=0;g<m;g+=1){x[g]=new Array(m);for(let y=0;y<m;y+=1)x[g][y]=null}return x})(s),u(0,0),u(s-7,0),u(0,s-7),T(),p(),B(h,w),o>=7&&C(h),c==null&&(c=D(o,a,f)),L(c,w)},u=function(h,w){for(let m=-1;m<=7;m+=1)if(!(h+m<=-1||s<=h+m))for(let x=-1;x<=7;x+=1)w+x<=-1||s<=w+x||(0<=m&&m<=6&&(x==0||x==6)||0<=x&&x<=6&&(m==0||m==6)||2<=m&&m<=4&&2<=x&&x<=4?i[h+m][w+x]=!0:i[h+m][w+x]=!1)},b=function(){let h=0,w=0;for(let m=0;m<8;m+=1){d(!0,m);let x=ge.getLostPoint(l);(m==0||h>x)&&(h=x,w=m)}return w},p=function(){for(let h=8;h<s-8;h+=1)i[h][6]==null&&(i[h][6]=h%2==0);for(let h=8;h<s-8;h+=1)i[6][h]==null&&(i[6][h]=h%2==0)},T=function(){let h=ge.getPatternPosition(o);for(let w=0;w<h.length;w+=1)for(let m=0;m<h.length;m+=1){let x=h[w],g=h[m];if(i[x][g]==null)for(let y=-2;y<=2;y+=1)for(let R=-2;R<=2;R+=1)y==-2||y==2||R==-2||R==2||y==0&&R==0?i[x+y][g+R]=!0:i[x+y][g+R]=!1}},C=function(h){let w=ge.getBCHTypeNumber(o);for(let m=0;m<18;m+=1){let x=!h&&(w>>m&1)==1;i[Math.floor(m/3)][m%3+s-8-3]=x}for(let m=0;m<18;m+=1){let x=!h&&(w>>m&1)==1;i[m%3+s-8-3][Math.floor(m/3)]=x}},B=function(h,w){let m=a<<3|w,x=ge.getBCHTypeInfo(m);for(let g=0;g<15;g+=1){let y=!h&&(x>>g&1)==1;g<6?i[g][8]=y:g<8?i[g+1][8]=y:i[s-15+g][8]=y}for(let g=0;g<15;g+=1){let y=!h&&(x>>g&1)==1;g<8?i[8][s-g-1]=y:g<9?i[8][15-g-1+1]=y:i[8][15-g-1]=y}i[s-8][8]=!h},L=function(h,w){let m=-1,x=s-1,g=7,y=0,R=ge.getMaskFunction(w);for(let S=s-1;S>0;S-=2)for(S==6&&(S-=1);;){for(let M=0;M<2;M+=1)if(i[x][S-M]==null){let P=!1;y<h.length&&(P=(h[y]>>>g&1)==1),R(x,S-M)&&(P=!P),i[x][S-M]=P,g-=1,g==-1&&(y+=1,g=7)}if(x+=m,x<0||s<=x){x-=m,m=-m;break}}},j=function(h,w){let m=0,x=0,g=0,y=new Array(w.length),R=new Array(w.length);for(let A=0;A<w.length;A+=1){let N=w[A].dataCount,H=w[A].totalCount-N;x=Math.max(x,N),g=Math.max(g,H),y[A]=new Array(N);for(let V=0;V<y[A].length;V+=1)y[A][V]=255&h.getBuffer()[V+m];m+=N;let le=ge.getErrorCorrectPolynomial(H),ve=Ve(y[A],le.getLength()-1).mod(le);R[A]=new Array(le.getLength()-1);for(let V=0;V<R[A].length;V+=1){let Te=V+ve.getLength()-R[A].length;R[A][V]=Te>=0?ve.getAt(Te):0}}let S=0;for(let A=0;A<w.length;A+=1)S+=w[A].totalCount;let M=new Array(S),P=0;for(let A=0;A<x;A+=1)for(let N=0;N<w.length;N+=1)A<y[N].length&&(M[P]=y[N][A],P+=1);for(let A=0;A<g;A+=1)for(let N=0;N<w.length;N+=1)A<R[N].length&&(M[P]=R[N][A],P+=1);return M},D=function(h,w,m){let x=Qr.getRSBlocks(h,w),g=Zr();for(let R=0;R<m.length;R+=1){let S=m[R];g.put(S.getMode(),4),g.put(S.getLength(),ge.getLengthInBits(S.getMode(),h)),S.write(g)}let y=0;for(let R=0;R<x.length;R+=1)y+=x[R].dataCount;if(g.getLengthInBits()>y*8)throw"code length overflow. ("+g.getLengthInBits()+">"+y*8+")";for(g.getLengthInBits()+4<=y*8&&g.put(0,4);g.getLengthInBits()%8!=0;)g.putBit(!1);for(;!(g.getLengthInBits()>=y*8||(g.put(236,8),g.getLengthInBits()>=y*8));)g.put(17,8);return j(g,x)};l.addData=function(h,w){w=w||"Byte";let m=null;switch(w){case"Numeric":m=yo(h);break;case"Alphanumeric":m=Eo(h);break;case"Byte":m=Ro(h);break;case"Kanji":m=To(h);break;default:throw"mode:"+w}f.push(m),c=null},l.isDark=function(h,w){if(h<0||s<=h||w<0||s<=w)throw h+","+w;return i[h][w]},l.getModuleCount=function(){return s},l.make=function(){if(o<1){let h=1;for(;h<40;h++){let w=Qr.getRSBlocks(h,a),m=Zr();for(let g=0;g<f.length;g++){let y=f[g];m.put(y.getMode(),4),m.put(y.getLength(),ge.getLengthInBits(y.getMode(),h)),y.write(m)}let x=0;for(let g=0;g<w.length;g++)x+=w[g].dataCount;if(m.getLengthInBits()<=x*8)break}o=h}d(!1,b())},l.createTableTag=function(h,w){h=h||2,w=typeof w>"u"?h*4:w;let m="";m+='<table style="',m+=" border-width: 0px; border-style: none;",m+=" border-collapse: collapse;",m+=" padding: 0px; margin: "+w+"px;",m+='">',m+="<tbody>";for(let x=0;x<l.getModuleCount();x+=1){m+="<tr>";for(let g=0;g<l.getModuleCount();g+=1)m+='<td style="',m+=" border-width: 0px; border-style: none;",m+=" border-collapse: collapse;",m+=" padding: 0px; margin: 0px;",m+=" width: "+h+"px;",m+=" height: "+h+"px;",m+=" background-color: ",m+=l.isDark(x,g)?"#000000":"#ffffff",m+=";",m+='"/>';m+="</tr>"}return m+="</tbody>",m+="</table>",m},l.createSvgTag=function(h,w,m,x){let g={};typeof arguments[0]=="object"&&(g=arguments[0],h=g.cellSize,w=g.margin,m=g.alt,x=g.title),h=h||2,w=typeof w>"u"?h*4:w,m=typeof m=="string"?{text:m}:m||{},m.text=m.text||null,m.id=m.text?m.id||"qrcode-description":null,x=typeof x=="string"?{text:x}:x||{},x.text=x.text||null,x.id=x.text?x.id||"qrcode-title":null;let y=l.getModuleCount()*h+w*2,R,S,M,P,A="",N;for(N="l"+h+",0 0,"+h+" -"+h+",0 0,-"+h+"z ",A+='<svg version="1.1" xmlns="http://www.w3.org/2000/svg"',A+=g.scalable?"":' width="'+y+'px" height="'+y+'px"',A+=' viewBox="0 0 '+y+" "+y+'" ',A+=' preserveAspectRatio="xMinYMin meet"',A+=x.text||m.text?' role="img" aria-labelledby="'+J([x.id,m.id].join(" ").trim())+'"':"",A+=">",A+=x.text?'<title id="'+J(x.id)+'">'+J(x.text)+"</title>":"",A+=m.text?'<description id="'+J(m.id)+'">'+J(m.text)+"</description>":"",A+='<rect width="100%" height="100%" fill="white" cx="0" cy="0"/>',A+='<path d="',M=0;M<l.getModuleCount();M+=1)for(P=M*h+w,R=0;R<l.getModuleCount();R+=1)l.isDark(M,R)&&(S=R*h+w,A+="M"+S+","+P+N);return A+='" stroke="transparent" fill="black"/>',A+="</svg>",A},l.createDataURL=function(h,w){h=h||2,w=typeof w>"u"?h*4:w;let m=l.getModuleCount()*h+w*2,x=w,g=m-w;return Lo(m,m,function(y,R){if(x<=y&&y<g&&x<=R&&R<g){let S=Math.floor((y-x)/h),M=Math.floor((R-x)/h);return l.isDark(M,S)?0:1}else return 1})},l.createImgTag=function(h,w,m){h=h||2,w=typeof w>"u"?h*4:w;let x=l.getModuleCount()*h+w*2,g="";return g+="<img",g+=' src="',g+=l.createDataURL(h,w),g+='"',g+=' width="',g+=x,g+='"',g+=' height="',g+=x,g+='"',m&&(g+=' alt="',g+=J(m),g+='"'),g+="/>",g};let J=function(h){let w="";for(let m=0;m<h.length;m+=1){let x=h.charAt(m);switch(x){case"<":w+="&lt;";break;case">":w+="&gt;";break;case"&":w+="&amp;";break;case'"':w+="&quot;";break;default:w+=x;break}}return w},G=function(h){h=typeof h>"u"?2:h;let m=l.getModuleCount()*1+h*2,x=h,g=m-h,y,R,S,M,P,A={"\u2588\u2588":"\u2588","\u2588 ":"\u2580"," \u2588":"\u2584","  ":" "},N={"\u2588\u2588":"\u2580","\u2588 ":"\u2580"," \u2588":" ","  ":" "},H="";for(y=0;y<m;y+=2){for(S=Math.floor((y-x)/1),M=Math.floor((y+1-x)/1),R=0;R<m;R+=1)P="\u2588",x<=R&&R<g&&x<=y&&y<g&&l.isDark(S,Math.floor((R-x)/1))&&(P=" "),x<=R&&R<g&&x<=y+1&&y+1<g&&l.isDark(M,Math.floor((R-x)/1))?P+=" ":P+="\u2588",H+=h<1&&y+1>=g?N[P]:A[P];H+=`
`}return m%2&&h>0?H.substring(0,H.length-m-1)+Array(m+1).join("\u2580"):H.substring(0,H.length-1)};return l.createASCII=function(h,w){if(h=h||1,h<2)return G(w);h-=1,w=typeof w>"u"?h*2:w;let m=l.getModuleCount()*h+w*2,x=w,g=m-w,y,R,S,M,P=Array(h+1).join("\u2588\u2588"),A=Array(h+1).join("  "),N="",H="";for(y=0;y<m;y+=1){for(S=Math.floor((y-x)/h),H="",R=0;R<m;R+=1)M=1,x<=R&&R<g&&x<=y&&y<g&&l.isDark(S,Math.floor((R-x)/h))&&(M=0),H+=M?P:A;for(S=0;S<h;S+=1)N+=H+`
`}return N.substring(0,N.length-1)},l.renderTo2dContext=function(h,w){w=w||2;let m=l.getModuleCount();for(let x=0;x<m;x++)for(let g=0;g<m;g++)h.fillStyle=l.isDark(x,g)?"black":"white",h.fillRect(g*w,x*w,w,w)},l};Le.stringToBytes=function(e){let t=[];for(let r=0;r<e.length;r+=1){let n=e.charCodeAt(r);t.push(n&255)}return t};Le.createStringToBytes=function(e,t){let r=(function(){let o=Bo(e),a=function(){let c=o.read();if(c==-1)throw"eof";return c},i=0,s={};for(;;){let c=o.read();if(c==-1)break;let f=a(),l=a(),d=a(),u=String.fromCharCode(c<<8|f),b=l<<8|d;s[u]=b,i+=1}if(i!=t)throw i+" != "+t;return s})(),n=63;return function(o){let a=[];for(let i=0;i<o.length;i+=1){let s=o.charCodeAt(i);if(s<128)a.push(s);else{let c=r[o.charAt(i)];typeof c=="number"?(c&255)==c?a.push(c):(a.push(c>>>8),a.push(c&255)):a.push(n)}}return a}};var K={MODE_NUMBER:1,MODE_ALPHA_NUM:2,MODE_8BIT_BYTE:4,MODE_KANJI:8},We={L:1,M:0,Q:3,H:2},pe={PATTERN000:0,PATTERN001:1,PATTERN010:2,PATTERN011:3,PATTERN100:4,PATTERN101:5,PATTERN110:6,PATTERN111:7},ge=(function(){let e=[[],[6,18],[6,22],[6,26],[6,30],[6,34],[6,22,38],[6,24,42],[6,26,46],[6,28,50],[6,30,54],[6,32,58],[6,34,62],[6,26,46,66],[6,26,48,70],[6,26,50,74],[6,30,54,78],[6,30,56,82],[6,30,58,86],[6,34,62,90],[6,28,50,72,94],[6,26,50,74,98],[6,30,54,78,102],[6,28,54,80,106],[6,32,58,84,110],[6,30,58,86,114],[6,34,62,90,118],[6,26,50,74,98,122],[6,30,54,78,102,126],[6,26,52,78,104,130],[6,30,56,82,108,134],[6,34,60,86,112,138],[6,30,58,86,114,142],[6,34,62,90,118,146],[6,30,54,78,102,126,150],[6,24,50,76,102,128,154],[6,28,54,80,106,132,158],[6,32,58,84,110,136,162],[6,26,54,82,110,138,166],[6,30,58,86,114,142,170]],t=1335,r=7973,n=21522,o={},a=function(i){let s=0;for(;i!=0;)s+=1,i>>>=1;return s};return o.getBCHTypeInfo=function(i){let s=i<<10;for(;a(s)-a(t)>=0;)s^=t<<a(s)-a(t);return(i<<10|s)^n},o.getBCHTypeNumber=function(i){let s=i<<12;for(;a(s)-a(r)>=0;)s^=r<<a(s)-a(r);return i<<12|s},o.getPatternPosition=function(i){return e[i-1]},o.getMaskFunction=function(i){switch(i){case pe.PATTERN000:return function(s,c){return(s+c)%2==0};case pe.PATTERN001:return function(s,c){return s%2==0};case pe.PATTERN010:return function(s,c){return c%3==0};case pe.PATTERN011:return function(s,c){return(s+c)%3==0};case pe.PATTERN100:return function(s,c){return(Math.floor(s/2)+Math.floor(c/3))%2==0};case pe.PATTERN101:return function(s,c){return s*c%2+s*c%3==0};case pe.PATTERN110:return function(s,c){return(s*c%2+s*c%3)%2==0};case pe.PATTERN111:return function(s,c){return(s*c%3+(s+c)%2)%2==0};default:throw"bad maskPattern:"+i}},o.getErrorCorrectPolynomial=function(i){let s=Ve([1],0);for(let c=0;c<i;c+=1)s=s.multiply(Ve([1,be.gexp(c)],0));return s},o.getLengthInBits=function(i,s){if(1<=s&&s<10)switch(i){case K.MODE_NUMBER:return 10;case K.MODE_ALPHA_NUM:return 9;case K.MODE_8BIT_BYTE:return 8;case K.MODE_KANJI:return 8;default:throw"mode:"+i}else if(s<27)switch(i){case K.MODE_NUMBER:return 12;case K.MODE_ALPHA_NUM:return 11;case K.MODE_8BIT_BYTE:return 16;case K.MODE_KANJI:return 10;default:throw"mode:"+i}else if(s<41)switch(i){case K.MODE_NUMBER:return 14;case K.MODE_ALPHA_NUM:return 13;case K.MODE_8BIT_BYTE:return 16;case K.MODE_KANJI:return 12;default:throw"mode:"+i}else throw"type:"+s},o.getLostPoint=function(i){let s=i.getModuleCount(),c=0;for(let d=0;d<s;d+=1)for(let u=0;u<s;u+=1){let b=0,p=i.isDark(d,u);for(let T=-1;T<=1;T+=1)if(!(d+T<0||s<=d+T))for(let C=-1;C<=1;C+=1)u+C<0||s<=u+C||T==0&&C==0||p==i.isDark(d+T,u+C)&&(b+=1);b>5&&(c+=3+b-5)}for(let d=0;d<s-1;d+=1)for(let u=0;u<s-1;u+=1){let b=0;i.isDark(d,u)&&(b+=1),i.isDark(d+1,u)&&(b+=1),i.isDark(d,u+1)&&(b+=1),i.isDark(d+1,u+1)&&(b+=1),(b==0||b==4)&&(c+=3)}for(let d=0;d<s;d+=1)for(let u=0;u<s-6;u+=1)i.isDark(d,u)&&!i.isDark(d,u+1)&&i.isDark(d,u+2)&&i.isDark(d,u+3)&&i.isDark(d,u+4)&&!i.isDark(d,u+5)&&i.isDark(d,u+6)&&(c+=40);for(let d=0;d<s;d+=1)for(let u=0;u<s-6;u+=1)i.isDark(u,d)&&!i.isDark(u+1,d)&&i.isDark(u+2,d)&&i.isDark(u+3,d)&&i.isDark(u+4,d)&&!i.isDark(u+5,d)&&i.isDark(u+6,d)&&(c+=40);let f=0;for(let d=0;d<s;d+=1)for(let u=0;u<s;u+=1)i.isDark(u,d)&&(f+=1);let l=Math.abs(100*f/s/s-50)/5;return c+=l*10,c},o})(),be=(function(){let e=new Array(256),t=new Array(256);for(let n=0;n<8;n+=1)e[n]=1<<n;for(let n=8;n<256;n+=1)e[n]=e[n-4]^e[n-5]^e[n-6]^e[n-8];for(let n=0;n<255;n+=1)t[e[n]]=n;let r={};return r.glog=function(n){if(n<1)throw"glog("+n+")";return t[n]},r.gexp=function(n){for(;n<0;)n+=255;for(;n>=256;)n-=255;return e[n]},r})(),Ve=function(e,t){if(typeof e.length>"u")throw e.length+"/"+t;let r=(function(){let o=0;for(;o<e.length&&e[o]==0;)o+=1;let a=new Array(e.length-o+t);for(let i=0;i<e.length-o;i+=1)a[i]=e[i+o];return a})(),n={};return n.getAt=function(o){return r[o]},n.getLength=function(){return r.length},n.multiply=function(o){let a=new Array(n.getLength()+o.getLength()-1);for(let i=0;i<n.getLength();i+=1)for(let s=0;s<o.getLength();s+=1)a[i+s]^=be.gexp(be.glog(n.getAt(i))+be.glog(o.getAt(s)));return Ve(a,0)},n.mod=function(o){if(n.getLength()-o.getLength()<0)return n;let a=be.glog(n.getAt(0))-be.glog(o.getAt(0)),i=new Array(n.getLength());for(let s=0;s<n.getLength();s+=1)i[s]=n.getAt(s);for(let s=0;s<o.getLength();s+=1)i[s]^=be.gexp(be.glog(o.getAt(s))+a);return Ve(i,0).mod(o)},n},Qr=(function(){let e=[[1,26,19],[1,26,16],[1,26,13],[1,26,9],[1,44,34],[1,44,28],[1,44,22],[1,44,16],[1,70,55],[1,70,44],[2,35,17],[2,35,13],[1,100,80],[2,50,32],[2,50,24],[4,25,9],[1,134,108],[2,67,43],[2,33,15,2,34,16],[2,33,11,2,34,12],[2,86,68],[4,43,27],[4,43,19],[4,43,15],[2,98,78],[4,49,31],[2,32,14,4,33,15],[4,39,13,1,40,14],[2,121,97],[2,60,38,2,61,39],[4,40,18,2,41,19],[4,40,14,2,41,15],[2,146,116],[3,58,36,2,59,37],[4,36,16,4,37,17],[4,36,12,4,37,13],[2,86,68,2,87,69],[4,69,43,1,70,44],[6,43,19,2,44,20],[6,43,15,2,44,16],[4,101,81],[1,80,50,4,81,51],[4,50,22,4,51,23],[3,36,12,8,37,13],[2,116,92,2,117,93],[6,58,36,2,59,37],[4,46,20,6,47,21],[7,42,14,4,43,15],[4,133,107],[8,59,37,1,60,38],[8,44,20,4,45,21],[12,33,11,4,34,12],[3,145,115,1,146,116],[4,64,40,5,65,41],[11,36,16,5,37,17],[11,36,12,5,37,13],[5,109,87,1,110,88],[5,65,41,5,66,42],[5,54,24,7,55,25],[11,36,12,7,37,13],[5,122,98,1,123,99],[7,73,45,3,74,46],[15,43,19,2,44,20],[3,45,15,13,46,16],[1,135,107,5,136,108],[10,74,46,1,75,47],[1,50,22,15,51,23],[2,42,14,17,43,15],[5,150,120,1,151,121],[9,69,43,4,70,44],[17,50,22,1,51,23],[2,42,14,19,43,15],[3,141,113,4,142,114],[3,70,44,11,71,45],[17,47,21,4,48,22],[9,39,13,16,40,14],[3,135,107,5,136,108],[3,67,41,13,68,42],[15,54,24,5,55,25],[15,43,15,10,44,16],[4,144,116,4,145,117],[17,68,42],[17,50,22,6,51,23],[19,46,16,6,47,17],[2,139,111,7,140,112],[17,74,46],[7,54,24,16,55,25],[34,37,13],[4,151,121,5,152,122],[4,75,47,14,76,48],[11,54,24,14,55,25],[16,45,15,14,46,16],[6,147,117,4,148,118],[6,73,45,14,74,46],[11,54,24,16,55,25],[30,46,16,2,47,17],[8,132,106,4,133,107],[8,75,47,13,76,48],[7,54,24,22,55,25],[22,45,15,13,46,16],[10,142,114,2,143,115],[19,74,46,4,75,47],[28,50,22,6,51,23],[33,46,16,4,47,17],[8,152,122,4,153,123],[22,73,45,3,74,46],[8,53,23,26,54,24],[12,45,15,28,46,16],[3,147,117,10,148,118],[3,73,45,23,74,46],[4,54,24,31,55,25],[11,45,15,31,46,16],[7,146,116,7,147,117],[21,73,45,7,74,46],[1,53,23,37,54,24],[19,45,15,26,46,16],[5,145,115,10,146,116],[19,75,47,10,76,48],[15,54,24,25,55,25],[23,45,15,25,46,16],[13,145,115,3,146,116],[2,74,46,29,75,47],[42,54,24,1,55,25],[23,45,15,28,46,16],[17,145,115],[10,74,46,23,75,47],[10,54,24,35,55,25],[19,45,15,35,46,16],[17,145,115,1,146,116],[14,74,46,21,75,47],[29,54,24,19,55,25],[11,45,15,46,46,16],[13,145,115,6,146,116],[14,74,46,23,75,47],[44,54,24,7,55,25],[59,46,16,1,47,17],[12,151,121,7,152,122],[12,75,47,26,76,48],[39,54,24,14,55,25],[22,45,15,41,46,16],[6,151,121,14,152,122],[6,75,47,34,76,48],[46,54,24,10,55,25],[2,45,15,64,46,16],[17,152,122,4,153,123],[29,74,46,14,75,47],[49,54,24,10,55,25],[24,45,15,46,46,16],[4,152,122,18,153,123],[13,74,46,32,75,47],[48,54,24,14,55,25],[42,45,15,32,46,16],[20,147,117,4,148,118],[40,75,47,7,76,48],[43,54,24,22,55,25],[10,45,15,67,46,16],[19,148,118,6,149,119],[18,75,47,31,76,48],[34,54,24,34,55,25],[20,45,15,61,46,16]],t=function(o,a){let i={};return i.totalCount=o,i.dataCount=a,i},r={},n=function(o,a){switch(a){case We.L:return e[(o-1)*4+0];case We.M:return e[(o-1)*4+1];case We.Q:return e[(o-1)*4+2];case We.H:return e[(o-1)*4+3];default:return}};return r.getRSBlocks=function(o,a){let i=n(o,a);if(typeof i>"u")throw"bad rs block @ typeNumber:"+o+"/errorCorrectionLevel:"+a;let s=i.length/3,c=[];for(let f=0;f<s;f+=1){let l=i[f*3+0],d=i[f*3+1],u=i[f*3+2];for(let b=0;b<l;b+=1)c.push(t(d,u))}return c},r})(),Zr=function(){let e=[],t=0,r={};return r.getBuffer=function(){return e},r.getAt=function(n){let o=Math.floor(n/8);return(e[o]>>>7-n%8&1)==1},r.put=function(n,o){for(let a=0;a<o;a+=1)r.putBit((n>>>o-a-1&1)==1)},r.getLengthInBits=function(){return t},r.putBit=function(n){let o=Math.floor(t/8);e.length<=o&&e.push(0),n&&(e[o]|=128>>>t%8),t+=1},r},yo=function(e){let t=K.MODE_NUMBER,r=e,n={};n.getMode=function(){return t},n.getLength=function(i){return r.length},n.write=function(i){let s=r,c=0;for(;c+2<s.length;)i.put(o(s.substring(c,c+3)),10),c+=3;c<s.length&&(s.length-c==1?i.put(o(s.substring(c,c+1)),4):s.length-c==2&&i.put(o(s.substring(c,c+2)),7))};let o=function(i){let s=0;for(let c=0;c<i.length;c+=1)s=s*10+a(i.charAt(c));return s},a=function(i){if("0"<=i&&i<="9")return i.charCodeAt(0)-48;throw"illegal char :"+i};return n},Eo=function(e){let t=K.MODE_ALPHA_NUM,r=e,n={};n.getMode=function(){return t},n.getLength=function(a){return r.length},n.write=function(a){let i=r,s=0;for(;s+1<i.length;)a.put(o(i.charAt(s))*45+o(i.charAt(s+1)),11),s+=2;s<i.length&&a.put(o(i.charAt(s)),6)};let o=function(a){if("0"<=a&&a<="9")return a.charCodeAt(0)-48;if("A"<=a&&a<="Z")return a.charCodeAt(0)-65+10;switch(a){case" ":return 36;case"$":return 37;case"%":return 38;case"*":return 39;case"+":return 40;case"-":return 41;case".":return 42;case"/":return 43;case":":return 44;default:throw"illegal char :"+a}};return n},Ro=function(e){let t=K.MODE_8BIT_BYTE,r=e,n=Le.stringToBytes(e),o={};return o.getMode=function(){return t},o.getLength=function(a){return n.length},o.write=function(a){for(let i=0;i<n.length;i+=1)a.put(n[i],8)},o},To=function(e){let t=K.MODE_KANJI,r=e,n=Le.stringToBytes;(function(i,s){let c=n(i);if(c.length!=2||(c[0]<<8|c[1])!=s)throw"sjis not supported."})("\u53CB",38726);let o=n(e),a={};return a.getMode=function(){return t},a.getLength=function(i){return~~(o.length/2)},a.write=function(i){let s=o,c=0;for(;c+1<s.length;){let f=(255&s[c])<<8|255&s[c+1];if(33088<=f&&f<=40956)f-=33088;else if(57408<=f&&f<=60351)f-=49472;else throw"illegal char at "+(c+1)+"/"+f;f=(f>>>8&255)*192+(f&255),i.put(f,13),c+=2}if(c<s.length)throw"illegal char at "+(c+1)},a},Jr=function(){let e=[],t={};return t.writeByte=function(r){e.push(r&255)},t.writeShort=function(r){t.writeByte(r),t.writeByte(r>>>8)},t.writeBytes=function(r,n,o){n=n||0,o=o||r.length;for(let a=0;a<o;a+=1)t.writeByte(r[a+n])},t.writeString=function(r){for(let n=0;n<r.length;n+=1)t.writeByte(r.charCodeAt(n))},t.toByteArray=function(){return e},t.toString=function(){let r="";r+="[";for(let n=0;n<e.length;n+=1)n>0&&(r+=","),r+=e[n];return r+="]",r},t},Ao=function(){let e=0,t=0,r=0,n="",o={},a=function(s){n+=String.fromCharCode(i(s&63))},i=function(s){if(s<0)throw"n:"+s;if(s<26)return 65+s;if(s<52)return 97+(s-26);if(s<62)return 48+(s-52);if(s==62)return 43;if(s==63)return 47;throw"n:"+s};return o.writeByte=function(s){for(e=e<<8|s&255,t+=8,r+=1;t>=6;)a(e>>>t-6),t-=6},o.flush=function(){if(t>0&&(a(e<<6-t),e=0,t=0),r%3!=0){let s=3-r%3;for(let c=0;c<s;c+=1)n+="="}},o.toString=function(){return n},o},Bo=function(e){let t=e,r=0,n=0,o=0,a={};a.read=function(){for(;o<8;){if(r>=t.length){if(o==0)return-1;throw"unexpected end of file./"+o}let c=t.charAt(r);if(r+=1,c=="=")return o=0,-1;if(c.match(/^\s$/))continue;n=n<<6|i(c.charCodeAt(0)),o+=6}let s=n>>>o-8&255;return o-=8,s};let i=function(s){if(65<=s&&s<=90)return s-65;if(97<=s&&s<=122)return s-97+26;if(48<=s&&s<=57)return s-48+52;if(s==43)return 62;if(s==47)return 63;throw"c:"+s};return a},Fo=function(e,t){let r=e,n=t,o=new Array(e*t),a={};a.setPixel=function(f,l,d){o[l*r+f]=d},a.write=function(f){f.writeString("GIF87a"),f.writeShort(r),f.writeShort(n),f.writeByte(128),f.writeByte(0),f.writeByte(0),f.writeByte(0),f.writeByte(0),f.writeByte(0),f.writeByte(255),f.writeByte(255),f.writeByte(255),f.writeString(","),f.writeShort(0),f.writeShort(0),f.writeShort(r),f.writeShort(n),f.writeByte(0);let l=2,d=s(l);f.writeByte(l);let u=0;for(;d.length-u>255;)f.writeByte(255),f.writeBytes(d,u,255),u+=255;f.writeByte(d.length-u),f.writeBytes(d,u,d.length-u),f.writeByte(0),f.writeString(";")};let i=function(f){let l=f,d=0,u=0,b={};return b.write=function(p,T){if(p>>>T)throw"length over";for(;d+T>=8;)l.writeByte(255&(p<<d|u)),T-=8-d,p>>>=8-d,u=0,d=0;u=p<<d|u,d=d+T},b.flush=function(){d>0&&l.writeByte(u)},b},s=function(f){let l=1<<f,d=(1<<f)+1,u=f+1,b=c();for(let L=0;L<l;L+=1)b.add(String.fromCharCode(L));b.add(String.fromCharCode(l)),b.add(String.fromCharCode(d));let p=Jr(),T=i(p);T.write(l,u);let C=0,B=String.fromCharCode(o[C]);for(C+=1;C<o.length;){let L=String.fromCharCode(o[C]);C+=1,b.contains(B+L)?B=B+L:(T.write(b.indexOf(B),u),b.size()<4095&&(b.size()==1<<u&&(u+=1),b.add(B+L)),B=L)}return T.write(b.indexOf(B),u),T.write(d,u),T.flush(),p.toByteArray()},c=function(){let f={},l=0,d={};return d.add=function(u){if(d.contains(u))throw"dup key:"+u;f[u]=l,l+=1},d.size=function(){return l},d.indexOf=function(u){return f[u]},d.contains=function(u){return typeof f[u]<"u"},d};return a},Lo=function(e,t,r){let n=Fo(e,t);for(let s=0;s<t;s+=1)for(let c=0;c<e;c+=1)n.setPixel(c,s,r(c,s));let o=Jr();n.write(o);let a=Ao(),i=o.toByteArray();for(let s=0;s<i.length;s+=1)a.writeByte(i[s]);return a.flush(),"data:image/gif;base64,"+a},en=Le,cs=Le.stringToBytes;var So=[14,26,42,62,84,106,122,152,180,213],Mo=500,ko=new TextEncoder,No={size:0,path:""};function $o(e){let t=ko.encode(e).length,r=So.findIndex(n=>t+3<=n);return r===-1?10:r+1}var _e=new Map;function Rt(e){let t=_e.get(e);if(t)return _e.delete(e),_e.set(e,t),t;let r;try{r=en($o(e),"M"),r.addData(e),r.make()}catch{return No}let n=r.getModuleCount(),o="";for(let i=0;i<n;i++){let s=0;for(;s<n;){if(!r.isDark(i,s)){s++;continue}let c=s;for(;s<n&&r.isDark(i,s);)s++;o+=`M${c} ${i}h${s-c}v1H${c}z`}}let a={size:n,path:o};if(_e.size>=Mo){let i=_e.keys().next().value;i!==void 0&&_e.delete(i)}return _e.set(e,a),a}var Et="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";function Po(e=10){let t=Math.max(0,e|0);if(t===0)return"";let r="";if(typeof crypto<"u"&&typeof crypto.getRandomValues=="function"){let n=new Uint32Array(t);crypto.getRandomValues(n);for(let o=0;o<t;o++)r+=Et[n[o]%Et.length]}else for(let n=0;n<t;n++)r+=Et[Math.floor(Math.random()*Et.length)];return r}function Tt(e,t,r=!1){return!r||t.toUpperCase()==="UNIQUE"?e:`${e}-${Po(10)}`}var Io=.35,vo=/^#.+#$/,an=/\((?!\{[A-Za-z]\}\))[^)]*\)/g,sn=/\[\[.*?\]\]|\[.*?\]|\{[A-Za-z0-9]\}|[^\s\[\]\{\}.,;:!?—•()]+|[.,;:!?—•()]+|\s+/g,Qt=/^\s*(\{[A-Za-z]\}|•|\[{1,2}(?:Completed|Accomplie|Completada|Vollbracht|Eseguita)\]{1,2})/i,tn=/^[.,;:!?—]+$/,Oo=/^[.!?]+$/;function je(e){return typeof e=="string"&&vo.test(e.trim())}function Ge(e){return e==null?"":String(e).trim().replace(/^#(.+)#$/,"$1")}function ie(e,t){if(e!=null&&e!==""){let r=Number(Ge(e));if(Number.isFinite(r))return Math.round(r)}return t!=null&&Number.isFinite(Number(t))?Math.round(Number(t)):null}function cn(e,t){if(Ce(e)!=="RARE")return{mainCost:!1,recallCost:!1,forest:!1,mountain:!1,ocean:!1};let r=(n,o,a)=>n?!0:!t||o===null?!1:o!==a;return{mainCost:r(je(e.displayCosts?.main),ie(e.displayCosts?.main,e.mainCost),t?ie(t.displayCosts?.main,t.mainCost):null),recallCost:r(je(e.displayCosts?.recall),ie(e.displayCosts?.recall,e.recallCost),t?ie(t.displayCosts?.recall,t.recallCost):null),forest:r(je(e.displayPowers?.forest),ie(e.displayPowers?.forest,e.forestPower),t?ie(t.displayPowers?.forest,t.forestPower):null),mountain:r(je(e.displayPowers?.mountain),ie(e.displayPowers?.mountain,e.mountainPower),t?ie(t.displayPowers?.mountain,t.mountainPower):null),ocean:r(je(e.displayPowers?.ocean),ie(e.displayPowers?.ocean,e.oceanPower),t?ie(t.displayPowers?.ocean,t.oceanPower):null)}}function rn(e){return e?.trim()?e.split(/  |\r?\n/).map(t=>t.trim()).filter(t=>t.length>0):[]}function Zt(e){return e.trim()?e.replace(an,"").trim():""}function Do(e){let t=[],r=0;for(let n of e.matchAll(an)){let o=n.index??0;o>r&&t.push({isReminder:!1,text:e.slice(r,o)}),t.push({isReminder:!0,text:n[0]}),r=o+n[0].length}return r<e.length&&t.push({isReminder:!1,text:e.slice(r)}),t}function ln(e){return/^\s+$/.test(e)}function fn(e){return e.replace(/\u00a0/g," ").replace(/’/g,"'").toLowerCase()}function nn(e){return e.trim().replace(/^\[+|\]+$/g,"").toUpperCase()}function Jt(e){if(!e.trim())return[];let t=[];for(let r of e.matchAll(sn))ln(r[0])||t.push(fn(r[0]));return t}function Uo(e,t){let r=new Array(t.length+1).fill(0);for(let n=0;n<e.length;n++){let o=0;for(let a=0;a<t.length;a++){let i=r[a+1];r[a+1]=e[n]===t[a]?o+1:Math.max(r[a+1],r[a]),o=i}}return r[t.length]}function on(e){let t=0;for(;t<e.length&&/\s/.test(e[t]);)t++;let r=e.length;for(;r>t&&/\s/.test(e[r-1]);)r--;return t>=r?e:`${e.slice(0,t)}#${e.slice(t,r)}#${e.slice(r)}`}function Ho(e,t){if(!t.trim()||t.includes("#"))return t;let r=Do(t);if(e===null)return r.map(C=>C.isReminder?C.text:on(C.text)).join("");let n=Jt(Zt(e)),o=[];for(let C=0;C<r.length;C++)if(!r[C].isReminder)for(let B of r[C].text.matchAll(sn))o.push({segIndex:C,text:B[0],isSpace:ln(B[0])});let a=[];for(let C=0;C<o.length;C++)o[C].isSpace||a.push(C);if(a.length===0)return t;if(n.length===0)return r.map(C=>C.isReminder?C.text:on(C.text)).join("");let i=n.length,s=a.length,c=a.map(C=>fn(o[C].text)),f=Array.from({length:i+1},()=>new Array(s+1).fill(0));for(let C=i-1;C>=0;C--)for(let B=s-1;B>=0;B--)f[C][B]=n[C]===c[B]?f[C+1][B+1]+1:Math.max(f[C+1][B],f[C][B+1]);let l=new Array(o.length).fill(!1),d=0,u=0;for(;d<i&&u<s;)n[d]===c[u]?(l[a[u]]=!0,d++,u++):f[d+1][u]>=f[d][u+1]?d++:u++;let b=new Array(o.length).fill(!1);for(let C of a)b[C]=!l[C];for(let C=1;C<a.length-1;C++){let B=a[C],L=a[C-1],j=a[C+1];if(!b[B]&&b[L]&&b[j]&&o[B].segIndex===o[L].segIndex&&o[B].segIndex===o[j].segIndex){let D=o[B].text;(D.length<=3||tn.test(D))&&(b[B]=!0)}}if(a.length>1){let C=a[a.length-1],B=a[a.length-2];if(!b[C]&&b[B]&&o[C].segIndex===o[B].segIndex&&Oo.test(o[C].text)){let L=-1,j=!0;for(let D=0;D<a.length-1;D++)if(!b[a[D]]){if(D===0&&Qt.test(o[a[D]].text)){L=D;continue}if(D===1&&L===0&&tn.test(o[a[D]].text))continue;j=!1;break}j&&(b[C]=!0)}}for(let C=1;C<o.length-1;C++)o[C].isSpace&&b[C-1]&&b[C+1]&&o[C].segIndex===o[C-1].segIndex&&o[C].segIndex===o[C+1].segIndex&&(b[C]=!0);let p=[],T=0;for(let C=0;C<r.length;C++){if(r[C].isReminder){p.push(r[C].text);continue}let B=!1;for(;T<o.length&&o[T].segIndex===C;)b[T]&&!B?(p.push("#"),B=!0):!b[T]&&B&&(p.push("#"),B=!1),p.push(o[T].text),T++;B&&p.push("#")}return p.join("")}function er(e,t){if(!t?.trim())return t??"";if(t.includes("#"))return t;let r=rn(e),n=rn(t);if(n.length===0)return t;let o=r.map(Zt),a=n.map(Zt),i=o.map(Jt),s=a.map(Jt),c=new Set,f=new Map;for(let d=0;d<s.length;d++)for(let u=0;u<i.length;u++)if(!c.has(u)&&s[d].length===i[u].length&&s[d].every((b,p)=>b===i[u][p])){f.set(d,u),c.add(u);break}let l=[];for(let d=0;d<s.length;d++)if(!f.has(d))for(let u=0;u<i.length;u++){if(c.has(u))continue;let b=i[u].length+s[d].length;if(b===0)continue;let p=2*Uo(i[u],s[d])/b;p>=Io&&l.push({ratio:p,ri:d,ci:u})}l.sort((d,u)=>u.ratio-d.ratio||d.ri-u.ri||d.ci-u.ci);for(let{ri:d,ci:u}of l)!f.has(d)&&!c.has(u)&&(f.set(d,u),c.add(u));for(let d=0;d<a.length;d++){if(f.has(d))continue;let u=Qt.exec(a[d]);if(!u)continue;let b=nn(u[1]);for(let p=0;p<o.length;p++){if(c.has(p))continue;let T=Qt.exec(o[p]);if(T&&nn(T[1])===b){f.set(d,p),c.add(p);break}}}return n.map((d,u)=>{let b=f.get(u);return Ho(b!==void 0?r[b]:null,d)}).join(`
`)}var un="ac-card-renderer-styles",dn="ac-card-renderer-fonts",Yo="/assets/card-renderer",At="http://www.w3.org/2000/svg",Xo="1.3983 -0.3983 0 0 0  0 1 0 0 0  0 -0.0429 1.0429 0 0  0 0 0 1 0",ye="ac-cr-adobe-rgb",qo="ac-cr-adobe-rgb-defs";function nr(e,t=ye){let r=e.createElementNS(At,"svg");r.setAttribute("class","ac-card-color-filter"),r.setAttribute("width","0"),r.setAttribute("height","0"),r.setAttribute("aria-hidden","true");let n=e.createElementNS(At,"defs"),o=e.createElementNS(At,"filter");o.setAttribute("id",t),o.setAttribute("color-interpolation-filters","linearRGB");let a=e.createElementNS(At,"feColorMatrix");return a.setAttribute("type","matrix"),a.setAttribute("values",Xo),o.appendChild(a),n.appendChild(o),r.appendChild(n),r}function zo(e){if(!e.getElementById(ye)&&e.body){let t=nr(e,ye);t.id=qo,e.body.appendChild(t)}return ye}function gn(e){return(e&&e.trim()?e:Yo).replace(/\/+$/,"")}function Qe(e){return e.replace(/[&<>"']/g,t=>{switch(t){case"&":return"&amp;";case"<":return"&lt;";case">":return"&gt;";case'"':return"&quot;";default:return"&#39;"}})}function Q(e){return`${(e/U*100).toFixed(3)}cqw`}function Ft(e){let t=Number.isFinite(e?.zoom)?Math.min(300,Math.max(100,Number(e.zoom))):me.zoom,r=Number.isFinite(e?.x)?Math.min(100,Math.max(0,Number(e.x))):me.x,n=Number.isFinite(e?.y)?Math.min(100,Math.max(0,Number(e.y))):me.y,o=!!e?.flipX;return{zoom:t,x:r,y:n,flipX:o}}function Ze(e){let t=gn(e);return`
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
`}var Ee=`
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

.ac-card-face.is-black-bleed .ac-card-art-stage {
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
  filter: drop-shadow(0 0.42cqw 0.85cqw rgba(0, 0, 0, 0.52));
}

.ac-card-biome-badge--f { top: 23.3%; }
.ac-card-biome-badge--m { top: 30.0%; }
.ac-card-biome-badge--o { top: 36.8%; }

.ac-card-frame-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: fill;
  z-index: 3;
  pointer-events: none;
}

.ac-card-perm-badge {
  position: absolute;
  z-index: 4;
  left: 12.35%;
  width: 9.4cqw;
  height: 9.0cqw;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 0.8cqw;
  pointer-events: none;
}

.ac-card-perm-badge svg {
  display: block;
  width: 82%;
  height: 82%;
}

.ac-card-cost {
  position: absolute;
  z-index: 4;
  transform: translate(-50%, -50%);
  font-weight: 800;
  color: #ffffff;
  text-shadow: 0 0.28cqw 0.58cqw rgba(0, 0, 0, 0.58), 0 0 0.24cqw rgba(0, 0, 0, 0.34);
  line-height: 1;
  white-space: nowrap;
  pointer-events: none;
}

.ac-card-cost--main {
  left: 10.25%;
  top: 8.33%;
  font-size: 7.796cqw;
}

.ac-card-cost--main.is-double-digit {
  font-size: 6.586cqw;
  letter-spacing: -0.05em;
}

.ac-card-cost--recall {
  left: 17.35%;
  top: 12.0%;
  font-size: 6.452cqw;
}

.ac-card-cost--recall.is-double-digit {
  font-size: 5.376cqw;
  letter-spacing: -0.05em;
}

.ac-card-cost.is-rare-diff {
  color: #fad669;
  text-shadow: 0 0.28cqw 0.62cqw rgba(0, 0, 0, 0.70), 0 0 0.28cqw rgba(0, 0, 0, 0.45);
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
  text-shadow: 0 0.22cqw 0.48cqw rgba(0, 0, 0, 0.52), 0 0 0.18cqw rgba(0, 0, 0, 0.28);
}

.ac-card-biome-row--f { top: 24.08%; }
.ac-card-biome-row--m { top: 30.52%; }
.ac-card-biome-row--o { top: 36.86%; }

.ac-card-biome-row.is-double-digit {
  font-size: 5.108cqw;
  letter-spacing: -0.05em;
}

.ac-card-biome-row.is-rare-diff {
  color: #fad669;
  text-shadow: 0 0.22cqw 0.52cqw rgba(0, 0, 0, 0.68), 0 0 0.22cqw rgba(0, 0, 0, 0.42);
}

.ac-card-hero-stats {
  position: absolute;
  z-index: 4;
  left: 0;
  right: 0;
  top: 64.73%;
  transform: translateY(-50%);
  pointer-events: none;
}

.ac-card-hero-slot-group {
  position: absolute;
  top: 50%;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.68cqw;
}

.ac-card-hero-slot-group--reserve {
  left: 31.15%;
}

.ac-card-hero-slot-group--landmarks {
  left: 67.45%;
}

.ac-card-hero-slot-label {
  font-size: 2.487cqw;
  font-weight: 400;
  letter-spacing: 0.025em;
  color: #ffffff;
  text-transform: uppercase;
  white-space: nowrap;
  transform: translateY(0.10em);
}

.ac-card-hero-slots {
  display: flex;
  align-items: center;
  gap: 0.48cqw;
}

.ac-card-hero-rect {
  display: block;
  width: 1.58cqw;
  height: 2.38cqw;
  border-radius: 0.08cqw;
  background: #ffffff;
}

.ac-card-perm-reminder {
  position: absolute;
  z-index: 4;
  left: 17.8%;
  right: 6.8%;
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

.ac-card-effects .ac-card-line.is-bullet {
  padding-left: 0.72em;
  text-indent: -0.72em;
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
  color: #8c6314;
}

.ac-card-effects.is-dark-box .gold {
  color: #f9cf5e;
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
  width: 63.8%;
  top: 82.4%;
  bottom: 6.5%;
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
.ac-card-echo .gold { color: #f9cf5e; }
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
  left: 84.6%;
  top: 86.5%;
  width: 17.0cqw;
  height: 17.0cqw;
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
  left: 84.6%;
  top: 86.5%;
  width: calc(17.0cqw * 0.22 * 1.24);
  height: calc(17.0cqw * 0.22 * 1.24);
  padding: calc(17.0cqw * 0.22 * 0.12);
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
  left: 7.3%;
  top: 95.15%;
  width: 5.8cqw;
  height: 3.3%;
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
  top: 95.25%;
  transform: translate(-50%, -50%);
  font-size: 2.688cqw;
  font-weight: 400;
  color: rgba(255, 255, 255, 0.92);
  white-space: pre;
  line-height: 1;
  pointer-events: none;
}

.ac-card-pen {
  font-family: 'alteredicons', sans-serif;
  font-style: normal;
  font-weight: 400;
  line-height: 0;
}
`;function Lt(e,t){let r=e??(typeof document<"u"?document:void 0);if(!r?.head)return;let n=r.getElementById(un);if(n)n.textContent!==Ee&&(n.textContent=Ee);else{let i=r.createElement("style");i.id=un,i.textContent=Ee,r.head.appendChild(i)}let o=Ze(t),a=r.getElementById(dn);if(a)a.textContent!==o&&(a.textContent=o);else{let i=r.createElement("style");i.id=dn,i.textContent=o,r.head.appendChild(i)}}async function or(e){Lt(void 0,e),!(typeof document>"u"||!("fonts"in document)||typeof document.fonts?.load!="function")&&await Promise.allSettled([document.fonts.load("400 24px HapticPro"),document.fonts.load("800 24px HapticPro"),document.fonts.load("italic 400 24px HapticPro"),document.fonts.load("24px alteredicons"),document.fonts.load("24px NotoSansSymbols-circled")])}function bn(e){return e?typeof e=="string"?{url:e,revoke:!1}:typeof URL<"u"&&typeof URL.createObjectURL=="function"?{url:URL.createObjectURL(e),revoke:!0}:null:null}function Ko(e,t,r){let n=0,o=null,a=!1,i=!1,s=()=>{e.onload=null,e.onerror=null},c=d=>{a||i||(a=!0,s(),e.classList.remove("is-loading"),d===null?e.classList.add("is-broken"):e.classList.remove("is-broken"),r?.(d))},f=d=>{if(!(a||i)){if(d!==null&&e.naturalWidth>0&&typeof e.decode=="function"){e.decode().catch(()=>{}).finally(()=>c(d));return}c(d)}},l=()=>{if(i)return;if(n>=t.length){f(null);return}let d=t[n++];if(!d){l();return}o=d,e.src=d,e.complete&&e.naturalWidth>0&&f(o)};return e.onload=()=>f(o),e.onerror=()=>{i||(n<t.length?l():f(null))},l(),()=>{i=!0,s()}}function Wo(e){let{size:t,path:r}=Rt(e);return`<svg viewBox="0 0 ${t} ${t}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" aria-label="${Qe(e)}"><rect width="${t}" height="${t}" fill="#ffffff"/><path d="${r}" fill="#000000"/></svg>`}function Vo(e,t){let r=e.displayPowers?.[t];if(r!=null&&r!==""){let o=Number(Ge(r));if(Number.isFinite(o))return Math.max(0,Math.round(o))}let n=t==="forest"?e.forestPower:t==="mountain"?e.mountainPower:e.oceanPower;return Number.isFinite(n)?Math.max(0,Math.round(Number(n))):0}var mn={en:{forest:"Forest",mountain:"Mountain",ocean:"Ocean"},fr:{forest:"For\xEAt",mountain:"Montagne",ocean:"Oc\xE9an"},es:{forest:"Bosque",mountain:"Monta\xF1a",ocean:"Oc\xE9ano"},de:{forest:"Wald",mountain:"Gebirge",ocean:"Ozean"},it:{forest:"Foresta",mountain:"Montagna",ocean:"Oceano"}},hn={en:{main:"Hand cost",recall:"Reserve cost"},fr:{main:"Co\xFBt de main",recall:"Co\xFBt de r\xE9serve"},es:{main:"Coste de mano",recall:"Coste de reserva"},de:{main:"Handkosten",recall:"Reservekosten"},it:{main:"Costo di mano",recall:"Costo di riserva"}};function jo(e){let t=(e.cardType?.reference??"").trim().toUpperCase();return t==="TOKEN_MANA"?!1:e.forestPower!=null||e.mountainPower!=null||e.oceanPower!=null||e.displayPowers?.forest!=null||e.displayPowers?.mountain!=null||e.displayPowers?.ocean!=null?!0:t==="TOKEN"?!1:e.mainCost!=null||e.recallCost!=null}function Go(e,t=!1){let r=e.length;return t?r>=32?32:r>=24?38:44:r>=34?26:r>=26?30:34}function Qo(e,t=!1){let r=e.length;return t&&r<22?31:r>=42?21:r>=36?23:r>=31?25:28}var tr=78.2,Bt=.48;function rr(e,t,r,n,o=""){let a=Math.max(12,Math.floor(n/100*U/(t*Bt))),i=Math.max(10,Math.floor(.64*U/(t*Bt))),s=t*1.2/z*100,c=t*.22/z*100,f=r;if(e.forEach((l,d)=>{let u=l.reduce((p,T)=>p+(T.kind==="text"?T.text.length:2),0),b=Math.max(1,u);for(;b>0;){let p=f+s<=tr?a:i;b-=p,f+=s}d<e.length-1&&(f+=c)}),o){let l=t*.92,d=l*1.18/z*100,u=Math.max(12,Math.floor(n/100*U/(l*Bt))),b=Math.max(10,Math.floor(.64*U/(l*Bt)));e.length>0&&(f+=t*.85/z*100);let p=o.length;for(;p>0;){let T=f+d<=tr?u:b;p-=T,f+=d}}return f-r}function Zo(e,t,r,n,o,a=""){let i=Math.max(0,n-r),s=rr(e,t,r,o,a);if(s>=i)return 0;let c=r+(i-s)/2,f=rr(e,t,c,o,a);return Math.max(0,Math.min(i-f,(i-f)/2))*(z/U)}function Jo(e){let t=e.length;return t>=105?21:t>=75?23:25}var pn={AX:{bg:"#f9efe5",icon:"#9b7969"},BR:{bg:"#fdeded",icon:"#a8736b"},LY:{bg:"#f2e9ec",icon:"#ba7c88"},MU:{bg:"#ebf4eb",icon:"#7f937c"},OR:{bg:"#d4dfeb",icon:"#698196"},YZ:{bg:"#f2eaf5",icon:"#877a9d"}};function ea(e,t){return`<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><circle cx="32" cy="32" r="27" fill="${e}"/><g transform="rotate(-45 32 32)"><path d="M27.5 12.5 A11.5 11.5 0 0 0 26.5 31.5 L26.5 47.5 A5.5 5.5 0 0 0 37.5 47.5 L37.5 31.5 A11.5 11.5 0 0 0 36.5 12.5 L36.5 21.5 A4.5 4.5 0 0 1 27.5 21.5 Z" fill="${t}"/><circle cx="32" cy="47.5" r="2.2" fill="${e}"/></g></svg>`}function ta(e){let t=e.length;return t>=60?16:t>=50?18:20}function ra(e,t,r){let n=bn(t.setLogoSource);if(n)return{sources:[n.url],isCustom:!0,revokeUrl:n.revoke?n.url:void 0};let o=xt(e.set,{cdnUrl:t.cdnUrl,communityCdnUrl:t.communityCdnUrl}),a=(e.set?.reference??he(e.reference??"")).toUpperCase(),i=[];return o&&i.push(o),a&&Ur.has(a)&&i.push(`${r}/logos/${a}.svg`),i.push(`${r}/logos/Altered-Swirl.svg`),{sources:i,isCustom:!!o}}function Re(e,t={},r){let n=r??document,o=gn(t.assetsBaseUrl);Lt(n,o);let a=se(t.locale??e.forge?.lang),i=Ct(e),s=Ce(e),c=cn(e,t.commonCard),f=ze(e,a),l=Ke[f],d=_t(f),u=Ft(t.bgTransform??e.artConfig??e.forge?.bgTransform),b=(e.set?.reference??he(e.reference??"")).toUpperCase(),p=n.createElement("span");p.className="ac-card-face",l.blackBleed&&p.classList.add("is-black-bleed"),s==="UNIQUE"&&p.classList.add("is-unique"),i==="BR"&&p.classList.add("is-bravos"),l.category==="hero"&&p.classList.add("is-hero"),(l.category==="landpermanent"||l.category==="exppermanent"||l.category==="feat"||f==="tok_perm"||f==="tok_ne_perm")&&p.classList.add("is-permanent"),p.dataset.reference=e.reference??"",p.dataset.frameType=f,p.dataset.locale=a;let T=[],C=[],B=[],L=!1,j=(_,E,F)=>{B.push(new Promise(k=>{let Y=Ko(_,E,I=>{L||F?.(I),k()});C.push(()=>{Y(),k()})}))},D=n.createElement("span");D.className="ac-card-art-stage";let J=n.createElement("span");J.className="ac-card-art-pan";let G=n.createElement("img");G.className="ac-card-art-img is-loading",G.alt=q(e.name,a),G.crossOrigin="anonymous",G.decoding="async",t.eager&&G.setAttribute("fetchpriority","high");let h=u,w=!1,m=_=>{J.style.transformOrigin=`${_.x}% ${_.y}%`,J.style.transform=`scale(${_.zoom/100})`,G.style.objectPosition=`${_.flipX?100-_.x:_.x}% ${_.y}%`,G.style.transform=_.flipX?"scaleX(-1)":"none"},x=_=>{h=Ft(_),m(w?me:h)};x(u);let g=`${o}/img/ALT_OFFICIAL_CARDBACK.png`,y=bn(t.illustrationSource),R;y?(y.revoke&&T.push(y.url),R=y.url===g?[y.url]:[y.url,g]):(R=bt(e,d,{cdnUrl:t.cdnUrl,communityCdnUrl:t.communityCdnUrl,locale:a}),R.includes(g)||R.push(g));let S=_=>{if(_){let E=zo(n);G.style.filter=`url(#${E})`,p.dataset.artColorFix="adobe-rgb"}else G.style.filter="",delete p.dataset.artColorFix};j(G,R,_=>{if(L)return;let E=_===null||_===g;w=E,p.dataset.artStatus=E?"fallback":"loaded",p.classList.toggle("is-art-fallback",E),S(!E&&He(_)),m(E?me:h),t.onArtStatus?.(E?"fallback":"loaded")}),J.appendChild(G),D.appendChild(J),p.appendChild(D);let M=l.showBiomes&&jo(e),P=M?yt.map(_=>Vo(e,_.key)):[];if(M){let _=Kr(P),E=n.createElement("span");E.className="ac-card-biome-badges",yt.forEach((F,k)=>{let Y=_[k],I=n.createElement("img");I.className=`ac-card-biome-badge ac-card-biome-badge--${F.row}`,I.alt="",I.crossOrigin="anonymous",j(I,[`${o}/biomes/ALT_COMPONENT_${F.file}_${Wr[Y]}.svg`]),E.appendChild(I)}),p.appendChild(E)}let A=n.createElement("img");A.className="ac-card-frame-img",A.alt="",A.crossOrigin="anonymous",A.decoding="sync";let N=`${o}/${zr(i,f)}`;j(A,[N]),p.appendChild(A);let H=hn[a]??hn.en,le=e.mainCost!==void 0&&e.mainCost!==null?String(e.mainCost):Ge(e.displayCosts?.main);if(l.showMainCost&&le!==""){let _=n.createElement("span"),E=["ac-card-cost","ac-card-cost--main"];le.length>=2&&E.push("is-double-digit"),c.mainCost&&E.push("is-rare-diff"),_.className=E.join(" "),_.setAttribute("aria-label",`${H.main} ${le}`),_.textContent=le,p.appendChild(_)}let Ie=e.recallCost!==void 0&&e.recallCost!==null?String(e.recallCost):Ge(e.displayCosts?.recall);if(l.showRecallCost&&Ie!==""){let _=n.createElement("span"),E=["ac-card-cost","ac-card-cost--recall"];Ie.length>=2&&E.push("is-double-digit"),c.recallCost&&E.push("is-rare-diff"),_.className=E.join(" "),_.setAttribute("aria-label",`${H.recall} ${Ie}`),_.textContent=Ie,p.appendChild(_)}let ve=q(e.name,a),V=n.createElement("span");V.className="ac-card-title",V.style.top=`${l.cardNameY}%`,V.style.fontSize=Q(Go(ve,l.category==="hero")),V.textContent=ve,p.appendChild(V);let Te=jr(e,a);if(Te){let _=n.createElement("span");_.className="ac-card-type",_.style.top=`${l.cardTypeY}%`,_.style.fontSize=Q(Qo(Te,l.category==="hero")),_.textContent=Te,p.appendChild(_)}if(M){let _=mn[a]??mn.en,E=n.createElement("span");E.className="ac-card-biomes",E.setAttribute("role","list"),yt.forEach((F,k)=>{let Y=n.createElement("span"),I=String(P[k]),O=["ac-card-biome-row",`ac-card-biome-row--${F.row}`];I.length>=2&&O.push("is-double-digit"),c[F.key]&&O.push("is-rare-diff"),Y.className=O.join(" "),Y.setAttribute("role","listitem"),Y.setAttribute("aria-label",`${_[F.key]} ${I}`),Y.textContent=I,E.appendChild(Y)}),p.appendChild(E)}if(l.showHeroStats){let _=n.createElement("span");_.className="ac-card-hero-stats";let E=e.reserve,F=typeof E=="number"&&Number.isFinite(E)&&E>0?Math.min(8,Math.round(E)):2,k=e.permanent,Y=Dr.test(e.reference??"")?3:2,I=typeof k=="number"&&Number.isFinite(k)&&k>0?Math.min(8,Math.round(k)):Y,O=Yr(a),X=n.createElement("span");X.className="ac-card-hero-slot-group ac-card-hero-slot-group--reserve",X.innerHTML=`<span class="ac-card-hero-slot-label">${Qe(O.reserve)}</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(F)}</span>`;let re=n.createElement("span");re.className="ac-card-hero-slot-group ac-card-hero-slot-group--landmarks",re.innerHTML=`<span class="ac-card-hero-slot-label">${Qe(O.landmarks)}</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(I)}</span>`,_.appendChild(X),_.appendChild(re),p.appendChild(_)}if(l.permanentTextY!=null&&l.permanentReminderKind){if(l.permanentReminderKind==="expedition"){let F=pn[i]??pn.AX,k=n.createElement("span");k.className="ac-card-perm-badge",k.setAttribute("aria-hidden","true"),k.style.top=`${l.permanentTextY}%`,k.style.backgroundColor=F.bg,k.innerHTML=ea(F.icon,F.bg),p.appendChild(k)}let _=Hr(l.permanentReminderKind,a),E=n.createElement("span");E.className="ac-card-perm-reminder",E.style.top=`${l.permanentTextY}%`,E.style.color=l.permanentTextColor??"#000000",E.style.fontSize=Q(Jo(_)),E.textContent=_,p.appendChild(E)}let Oe=q(e.mainEffect,a),De=qe(e.echoEffect,a),Pt=t.commonCard?q(t.commonCard.mainEffect,a):"",It=t.commonCard?qe(t.commonCard.echoEffect,a):"";if(l.category==="feat"){if(!De.trim()){let _=Xe(Oe);_.completed&&(Oe=_.main,De=_.completed)}if(t.commonCard&&!It.trim()){let _=Xe(Pt);_.completed&&(Pt=_.main,It=_.completed)}}s==="RARE"&&t.commonCard&&(Oe=er(Pt,Oe),De=er(It,De));let ee=Be(Oe),rt=Be(De),nt=q(e.flavorText,a).trim(),vt=nt.length>0&&l.category!=="hero"&&l.category!=="token",$=null,v=null,fe=0,ot=!1;if(ee.length>0||vt){let _=jt(ee);fe=ee.length>0?kr(_,ee.length,l.maxEffectPx??31,!!l.compactNarrow):Math.min(l.maxEffectPx??31,28);let E=l.effectsX===7?86:85,F=l.effectsX===7?65.5:64.5,k=l.compactNarrow&&!l.hasEchoBox?F:E;ot=l.hasEchoBox||!!l.compactNarrow,$=n.createElement("span");let Y=l.effectsColor.trim().toUpperCase()==="#FFFFFF";$.className=["ac-card-effects",ot&&"is-flex",Y&&"is-dark-box"].filter(Boolean).join(" "),$.style.left=`${l.effectsX}%`,$.style.width=`${k}%`,$.style.top=`${l.boxTop}%`,$.style.bottom=`${(100-l.boxBottom).toFixed(2)}%`,$.style.color=l.effectsColor,$.style.fontSize=Q(fe);let I=Math.max(0,l.boxBottom-l.boxTop),O=vt&&(ee.length===0||rr(ee,fe,l.boxTop,k,nt)<=I-1.5),X=vt?`<span class="ac-card-flavor${O?"":" is-hidden"}">${ee.length>0?'<span class="ac-card-flavor-rule" aria-hidden="true"></span>':""}<span class="ac-card-flavor-text">${Qe(nt)}</span></span>`:"";if(ot)$.innerHTML=wt(ee)+X;else{let re=Math.max(0,tr-l.boxTop)*(z/U),dt=re>0?`${re.toFixed(2)}cqw`:"0",ce=Zo(ee,fe,l.boxTop,l.boxBottom,E,O?nt:""),we=`<span class="ac-card-qr-spacer-top" style="height:${dt}"></span><span class="ac-card-qr-spacer"></span><span class="ac-card-vpad" style="height:${ce.toFixed(3)}cqw"></span>`;$.innerHTML=we+wt(ee)+X}v=$.querySelector(".ac-card-flavor"),p.appendChild($)}let ae=null,at=0;l.hasEchoBox&&rt.length>0&&(at=Nr(jt(rt),rt.length),ae=n.createElement("span"),ae.className="ac-card-echo",ae.style.fontSize=Q(at),ae.innerHTML=`<span class="ac-card-echo-inner">${wt(rt)}</span>`,p.appendChild(ae));let Vn=Tt(e.reference??"",s,t.qrNonce??!1),Ot=n.createElement("span");Ot.className="ac-card-qr",Ot.innerHTML=Wo(Vn),p.appendChild(Ot);let st=n.createElement("span");st.className="ac-card-qr-logo",st.setAttribute("aria-hidden","true");let it=n.createElement("img");if(it.alt="",it.crossOrigin="anonymous",j(it,[`${o}/logos/Altered-Swirl.svg`]),st.appendChild(it),p.appendChild(st),!(l.bakedFugueLogo&&b==="FUGUE"&&!t.setLogoSource&&!e.set?.hasLogo)){let _=ra(e,t,o);_.revokeUrl&&T.push(_.revokeUrl);let E=n.createElement("img");E.className="ac-card-set-logo"+(_.isCustom?" is-custom":""),E.alt=e.set?.reference??he(e.reference??""),E.crossOrigin="anonymous",j(E,_.sources),p.appendChild(E)}let Dt=Vr(e,a),ct=Gr(e),lt=t.footerCredit??"Altered Fan Content",jn=ct?`${Dt} -  X ${ct} - ${lt}`:`${Dt} - ${lt}`,ue=n.createElement("span");ue.className="ac-card-foot",ue.style.fontSize=Q(ta(jn));let Ut=n.createElement("span");if(Ut.className="ac-card-collector",Ut.textContent=Dt,ue.appendChild(Ut),ct){ue.appendChild(n.createTextNode(" -  "));let _=n.createElement("span");_.className="ac-card-artist",_.innerHTML=`<span class="ac-card-pen" aria-hidden="true">${Mr}</span> ${Qe(ct)}`,ue.appendChild(_)}if(lt){ue.appendChild(n.createTextNode(" - "));let _=n.createElement("span");_.className="ac-card-credit",_.textContent=lt,ue.appendChild(_)}p.appendChild(ue);let Ht=!1,xe=0,ft=()=>{if(L||Ht)return;let _=p.clientWidth;if(_){Ht=!0;try{if($&&fe>0){let E=$.clientHeight;if(E>0){let F=fe;$.style.fontSize=Q(F);let k=Math.max(1,.6/100*_),Y=Math.max(2,1.1/100*_);if(ot){for(v&&v.classList.add("is-hidden");F>13&&$.scrollHeight>E+1;)F-=1,$.style.fontSize=Q(F);if(v&&(ee.length===0||F===fe)){v.classList.remove("is-hidden");let O=Array.from($.querySelectorAll(".ac-card-line"))[0]??v,X=Math.max(0,v.offsetTop+v.offsetHeight-O.offsetTop);if($.scrollHeight>E+1||X>0&&X>E-Y)if(ee.length===0)for(;F>14&&($.scrollHeight>E+1||v.offsetHeight>E-k);)F-=1,$.style.fontSize=Q(F);else v.classList.add("is-hidden")}}else{let I=$.querySelector(".ac-card-vpad"),O=Array.from($.querySelectorAll(".ac-card-line"));if(I&&(O.length>0||v)){let X=ce=>{let we=O[0]??(ce?v:null),de=ce&&v?v:O[O.length-1];return!we||!de?0:Math.max(0,de.offsetTop+de.offsetHeight-we.offsetTop)};if(v&&v.classList.add("is-hidden"),I.style.height="0px",O.length>0)for(;F>13&&X(!1)>E-k;)F-=1,$.style.fontSize=Q(F);let re=!1;if(v&&(O.length===0||F===fe))if(v.classList.remove("is-hidden"),O.length===0){for(;F>14&&X(!0)>E-k;)F-=1,$.style.fontSize=Q(F);re=!0}else X(!0)<=E-Y?re=!0:v.classList.add("is-hidden");let dt=ce=>{let we=.0015*_;I.style.height="0px";let de=X(ce),te=Math.max(0,Math.min(E-de,(E-de)/2+we));for(let _r=0;_r<5;_r++){I.style.height=`${te.toFixed(1)}px`;let Ue=X(ce),mt=Math.max(0,Math.min(E-Ue,(E-Ue)/2+we));if(Math.abs(mt-te)<.8){te=mt;break}Ue>E?te=Math.max(0,te/2):Math.abs(Ue-de)<1?te=mt:te=(te+mt)/2,de=Ue}I.style.height=`${te.toFixed(1)}px`;let Xt=X(ce);return ce&&O.length>0&&Xt>E-k?!1:(te+Xt>E&&(te=Math.max(0,E-Xt)),I.style.height=`${(te/_*100).toFixed(3)}cqw`,!0)};!dt(re)&&v&&(v.classList.add("is-hidden"),dt(!1))}}}}if(ae&&at>0){let E=ae.clientHeight;if(E>0){let F=at;for(ae.style.fontSize=Q(F);F>10&&ae.scrollHeight>E+1;)F-=1,ae.style.fontSize=Q(F)}}}finally{Ht=!1}}},Yt=()=>{L||(typeof requestAnimationFrame=="function"?(xe&&cancelAnimationFrame(xe),xe=requestAnimationFrame(()=>{xe=0,ft()})):ft())},ut;typeof ResizeObserver<"u"&&(ut=new ResizeObserver(()=>Yt()),ut.observe(p)),"fonts"in n&&n.fonts?.ready&&n.fonts.ready.then(()=>Yt()),Yt();let Gn=Promise.allSettled(B).then(()=>{L||(ft(),p.dataset.ready="true",t.onReady?.())});return{element:p,ready:Gn,updateBgTransform:x,relayout:ft,cleanup:()=>{L=!0;for(let _ of C)_();C.length=0,xe&&typeof cancelAnimationFrame=="function"&&(cancelAnimationFrame(xe),xe=0),ut?.disconnect(),ut=void 0;for(let _ of T)try{URL.revokeObjectURL(_)}catch{}}}}function xn(e,t){if(e.match(/^[a-z]+:\/\//i))return e;if(e.match(/^\/\//))return window.location.protocol+e;if(e.match(/^[a-z]+:/i))return e;let r=document.implementation.createHTMLDocument(),n=r.createElement("base"),o=r.createElement("a");return r.head.appendChild(n),r.body.appendChild(o),t&&(n.href=t),o.href=e,o.href}var wn=(()=>{let e=0,t=()=>`0000${(Math.random()*36**4<<0).toString(36)}`.slice(-4);return()=>(e+=1,`u${t()}${e}`)})();function ne(e){let t=[];for(let r=0,n=e.length;r<n;r++)t.push(e[r]);return t}var Se=null;function Mt(e={}){return Se||(e.includeStyleProperties?(Se=e.includeStyleProperties,Se):(Se=ne(window.getComputedStyle(document.documentElement)),Se))}function St(e,t){let n=(e.ownerDocument.defaultView||window).getComputedStyle(e).getPropertyValue(t);return n?parseFloat(n.replace("px","")):0}function na(e){let t=St(e,"border-left-width"),r=St(e,"border-right-width");return e.clientWidth+t+r}function oa(e){let t=St(e,"border-top-width"),r=St(e,"border-bottom-width");return e.clientHeight+t+r}function ar(e,t={}){let r=t.width||na(e),n=t.height||oa(e);return{width:r,height:n}}function Cn(){let e,t;try{t=process}catch{}let r=t&&t.env?t.env.devicePixelRatio:null;return r&&(e=parseInt(r,10),Number.isNaN(e)&&(e=1)),e||window.devicePixelRatio||1}var Z=16384;function _n(e){(e.width>Z||e.height>Z)&&(e.width>Z&&e.height>Z?e.width>e.height?(e.height*=Z/e.width,e.width=Z):(e.width*=Z/e.height,e.height=Z):e.width>Z?(e.height*=Z/e.width,e.width=Z):(e.width*=Z/e.height,e.height=Z))}function Me(e){return new Promise((t,r)=>{let n=new Image;n.onload=()=>{n.decode().then(()=>{requestAnimationFrame(()=>t(n))})},n.onerror=r,n.crossOrigin="anonymous",n.decoding="async",n.src=e})}async function aa(e){return Promise.resolve().then(()=>new XMLSerializer().serializeToString(e)).then(encodeURIComponent).then(t=>`data:image/svg+xml;charset=utf-8,${t}`)}async function yn(e,t,r){let n="http://www.w3.org/2000/svg",o=document.createElementNS(n,"svg"),a=document.createElementNS(n,"foreignObject");return o.setAttribute("width",`${t}`),o.setAttribute("height",`${r}`),o.setAttribute("viewBox",`0 0 ${t} ${r}`),a.setAttribute("width","100%"),a.setAttribute("height","100%"),a.setAttribute("x","0"),a.setAttribute("y","0"),a.setAttribute("externalResourcesRequired","true"),o.appendChild(a),a.appendChild(e),aa(o)}var W=(e,t)=>{if(e instanceof t)return!0;let r=Object.getPrototypeOf(e);return r===null?!1:r.constructor.name===t.name||W(r,t)};function sa(e){let t=e.getPropertyValue("content");return`${e.cssText} content: '${t.replace(/'|"/g,"")}';`}function ia(e,t){return Mt(t).map(r=>{let n=e.getPropertyValue(r),o=e.getPropertyPriority(r);return`${r}: ${n}${o?" !important":""};`}).join(" ")}function ca(e,t,r,n){let o=`.${e}:${t}`,a=r.cssText?sa(r):ia(r,n);return document.createTextNode(`${o}{${a}}`)}function En(e,t,r,n){let o=window.getComputedStyle(e,r),a=o.getPropertyValue("content");if(a===""||a==="none")return;let i=wn();try{t.className=`${t.className} ${i}`}catch{return}let s=document.createElement("style");s.appendChild(ca(i,r,o,n)),t.appendChild(s)}function Rn(e,t,r){En(e,t,":before",r),En(e,t,":after",r)}var Tn="application/font-woff",An="image/jpeg",la={woff:Tn,woff2:Tn,ttf:"application/font-truetype",eot:"application/vnd.ms-fontobject",png:"image/png",jpg:An,jpeg:An,gif:"image/gif",tiff:"image/tiff",svg:"image/svg+xml",webp:"image/webp"};function fa(e){let t=/\.([^./]*?)$/g.exec(e);return t?t[1]:""}function ke(e){let t=fa(e).toLowerCase();return la[t]||""}function ua(e){return e.split(/,/)[1]}function Je(e){return e.search(/^(data:)/)!==-1}function ir(e,t){return`data:${t};base64,${e}`}async function cr(e,t,r){let n=await fetch(e,t);if(n.status===404)throw new Error(`Resource "${n.url}" not found`);let o=await n.blob();return new Promise((a,i)=>{let s=new FileReader;s.onerror=i,s.onloadend=()=>{try{a(r({res:n,result:s.result}))}catch(c){i(c)}},s.readAsDataURL(o)})}var sr={};function da(e,t,r){let n=e.replace(/\?.*/,"");return r&&(n=e),/ttf|otf|eot|woff2?/i.test(n)&&(n=n.replace(/.*\//,"")),t?`[${t}]${n}`:n}async function Ne(e,t,r){let n=da(e,t,r.includeQueryParams);if(sr[n]!=null)return sr[n];r.cacheBust&&(e+=(/\?/.test(e)?"&":"?")+new Date().getTime());let o;try{let a=await cr(e,r.fetchRequestInit,({res:i,result:s})=>(t||(t=i.headers.get("Content-Type")||""),ua(s)));o=ir(a,t)}catch(a){o=r.imagePlaceholder||"";let i=`Failed to fetch resource: ${e}`;a&&(i=typeof a=="string"?a:a.message),i&&console.warn(i)}return sr[n]=o,o}async function ma(e){let t=e.toDataURL();return t==="data:,"?e.cloneNode(!1):Me(t)}async function ha(e,t){if(e.currentSrc){let a=document.createElement("canvas"),i=a.getContext("2d");a.width=e.clientWidth,a.height=e.clientHeight,i?.drawImage(e,0,0,a.width,a.height);let s=a.toDataURL();return Me(s)}let r=e.poster,n=ke(r),o=await Ne(r,n,t);return Me(o)}async function pa(e,t){var r;try{if(!((r=e?.contentDocument)===null||r===void 0)&&r.body)return await et(e.contentDocument.body,t,!0)}catch{}return e.cloneNode(!1)}async function ga(e,t){return W(e,HTMLCanvasElement)?ma(e):W(e,HTMLVideoElement)?ha(e,t):W(e,HTMLIFrameElement)?pa(e,t):e.cloneNode(Bn(e))}var ba=e=>e.tagName!=null&&e.tagName.toUpperCase()==="SLOT",Bn=e=>e.tagName!=null&&e.tagName.toUpperCase()==="SVG";async function xa(e,t,r){var n,o;if(Bn(t))return t;let a=[];return ba(e)&&e.assignedNodes?a=ne(e.assignedNodes()):W(e,HTMLIFrameElement)&&(!((n=e.contentDocument)===null||n===void 0)&&n.body)?a=ne(e.contentDocument.body.childNodes):a=ne(((o=e.shadowRoot)!==null&&o!==void 0?o:e).childNodes),a.length===0||W(e,HTMLVideoElement)||await a.reduce((i,s)=>i.then(()=>et(s,r)).then(c=>{c&&t.appendChild(c)}),Promise.resolve()),t}function wa(e,t,r){let n=t.style;if(!n)return;let o=window.getComputedStyle(e);o.cssText?(n.cssText=o.cssText,n.transformOrigin=o.transformOrigin):Mt(r).forEach(a=>{let i=o.getPropertyValue(a);a==="font-size"&&i.endsWith("px")&&(i=`${Math.floor(parseFloat(i.substring(0,i.length-2)))-.1}px`),W(e,HTMLIFrameElement)&&a==="display"&&i==="inline"&&(i="block"),a==="d"&&t.getAttribute("d")&&(i=`path(${t.getAttribute("d")})`),n.setProperty(a,i,o.getPropertyPriority(a))})}function Ca(e,t){W(e,HTMLTextAreaElement)&&(t.innerHTML=e.value),W(e,HTMLInputElement)&&t.setAttribute("value",e.value)}function _a(e,t){if(W(e,HTMLSelectElement)){let n=Array.from(t.children).find(o=>e.value===o.getAttribute("value"));n&&n.setAttribute("selected","")}}function ya(e,t,r){return W(t,Element)&&(wa(e,t,r),Rn(e,t,r),Ca(e,t),_a(e,t)),t}async function Ea(e,t){let r=e.querySelectorAll?e.querySelectorAll("use"):[];if(r.length===0)return e;let n={};for(let a=0;a<r.length;a++){let s=r[a].getAttribute("xlink:href");if(s){let c=e.querySelector(s),f=document.querySelector(s);!c&&f&&!n[s]&&(n[s]=await et(f,t,!0))}}let o=Object.values(n);if(o.length){let a="http://www.w3.org/1999/xhtml",i=document.createElementNS(a,"svg");i.setAttribute("xmlns",a),i.style.position="absolute",i.style.width="0",i.style.height="0",i.style.overflow="hidden",i.style.display="none";let s=document.createElementNS(a,"defs");i.appendChild(s);for(let c=0;c<o.length;c++)s.appendChild(o[c]);e.appendChild(i)}return e}async function et(e,t,r){return!r&&t.filter&&!t.filter(e)?null:Promise.resolve(e).then(n=>ga(n,t)).then(n=>xa(e,n,t)).then(n=>ya(e,n,t)).then(n=>Ea(n,t))}var Fn=/url\((['"]?)([^'"]+?)\1\)/g,Ra=/url\([^)]+\)\s*format\((["']?)([^"']+)\1\)/g,Ta=/src:\s*(?:url\([^)]+\)\s*format\([^)]+\)[,;]\s*)+/g;function Aa(e){let t=e.replace(/([.*+?^${}()|\[\]\/\\])/g,"\\$1");return new RegExp(`(url\\(['"]?)(${t})(['"]?\\))`,"g")}function Ba(e){let t=[];return e.replace(Fn,(r,n,o)=>(t.push(o),r)),t.filter(r=>!Je(r))}async function Fa(e,t,r,n,o){try{let a=r?xn(t,r):t,i=ke(t),s;if(o){let c=await o(a);s=ir(c,i)}else s=await Ne(a,i,n);return e.replace(Aa(t),`$1${s}$3`)}catch{}return e}function La(e,{preferredFontFormat:t}){return t?e.replace(Ta,r=>{for(;;){let[n,,o]=Ra.exec(r)||[];if(!o)return"";if(o===t)return`src: ${n};`}}):e}function lr(e){return e.search(Fn)!==-1}async function kt(e,t,r){if(!lr(e))return e;let n=La(e,r);return Ba(n).reduce((a,i)=>a.then(s=>Fa(s,i,t,r)),Promise.resolve(n))}async function $e(e,t,r){var n;let o=(n=t.style)===null||n===void 0?void 0:n.getPropertyValue(e);if(o){let a=await kt(o,null,r);return t.style.setProperty(e,a,t.style.getPropertyPriority(e)),!0}return!1}async function Sa(e,t){await $e("background",e,t)||await $e("background-image",e,t),await $e("mask",e,t)||await $e("-webkit-mask",e,t)||await $e("mask-image",e,t)||await $e("-webkit-mask-image",e,t)}async function Ma(e,t){let r=W(e,HTMLImageElement);if(!(r&&!Je(e.src))&&!(W(e,SVGImageElement)&&!Je(e.href.baseVal)))return;let n=r?e.src:e.href.baseVal,o=await Ne(n,ke(n),t);await new Promise((a,i)=>{e.onload=a,e.onerror=t.onImageErrorHandler?(...c)=>{try{a(t.onImageErrorHandler(...c))}catch(f){i(f)}}:i;let s=e;s.decode&&(s.decode=a),s.loading==="lazy"&&(s.loading="eager"),r?(e.srcset="",e.src=o):e.href.baseVal=o})}async function ka(e,t){let n=ne(e.childNodes).map(o=>fr(o,t));await Promise.all(n).then(()=>e)}async function fr(e,t){W(e,Element)&&(await Sa(e,t),await Ma(e,t),await ka(e,t))}function Ln(e,t){let{style:r}=e;t.backgroundColor&&(r.backgroundColor=t.backgroundColor),t.width&&(r.width=`${t.width}px`),t.height&&(r.height=`${t.height}px`);let n=t.style;return n!=null&&Object.keys(n).forEach(o=>{r[o]=n[o]}),e}var Sn={};async function Mn(e){let t=Sn[e];if(t!=null)return t;let n=await(await fetch(e)).text();return t={url:e,cssText:n},Sn[e]=t,t}async function kn(e,t){let r=e.cssText,n=/url\(["']?([^"')]+)["']?\)/g,a=(r.match(/url\([^)]+\)/g)||[]).map(async i=>{let s=i.replace(n,"$1");return s.startsWith("https://")||(s=new URL(s,e.url).href),cr(s,t.fetchRequestInit,({result:c})=>(r=r.replace(i,`url(${c})`),[i,c]))});return Promise.all(a).then(()=>r)}function Nn(e){if(e==null)return[];let t=[],r=/(\/\*[\s\S]*?\*\/)/gi,n=e.replace(r,""),o=new RegExp("((@.*?keyframes [\\s\\S]*?){([\\s\\S]*?}\\s*?)})","gi");for(;;){let c=o.exec(n);if(c===null)break;t.push(c[0])}n=n.replace(o,"");let a=/@import[\s\S]*?url\([^)]*\)[\s\S]*?;/gi,i="((\\s*?(?:\\/\\*[\\s\\S]*?\\*\\/)?\\s*?@media[\\s\\S]*?){([\\s\\S]*?)}\\s*?})|(([\\s\\S]*?){([\\s\\S]*?)})",s=new RegExp(i,"gi");for(;;){let c=a.exec(n);if(c===null){if(c=s.exec(n),c===null)break;a.lastIndex=s.lastIndex}else s.lastIndex=a.lastIndex;t.push(c[0])}return t}async function Na(e,t){let r=[],n=[];return e.forEach(o=>{if("cssRules"in o)try{ne(o.cssRules||[]).forEach((a,i)=>{if(a.type===CSSRule.IMPORT_RULE){let s=i+1,c=a.href,f=Mn(c).then(l=>kn(l,t)).then(l=>Nn(l).forEach(d=>{try{o.insertRule(d,d.startsWith("@import")?s+=1:o.cssRules.length)}catch(u){console.error("Error inserting rule from remote css",{rule:d,error:u})}})).catch(l=>{console.error("Error loading remote css",l.toString())});n.push(f)}})}catch(a){let i=e.find(s=>s.href==null)||document.styleSheets[0];o.href!=null&&n.push(Mn(o.href).then(s=>kn(s,t)).then(s=>Nn(s).forEach(c=>{i.insertRule(c,i.cssRules.length)})).catch(s=>{console.error("Error loading remote stylesheet",s)})),console.error("Error inlining remote css file",a)}}),Promise.all(n).then(()=>(e.forEach(o=>{if("cssRules"in o)try{ne(o.cssRules||[]).forEach(a=>{r.push(a)})}catch(a){console.error(`Error while reading CSS rules from ${o.href}`,a)}}),r))}function $a(e){return e.filter(t=>t.type===CSSRule.FONT_FACE_RULE).filter(t=>lr(t.style.getPropertyValue("src")))}async function Pa(e,t){if(e.ownerDocument==null)throw new Error("Provided element is not within a Document");let r=ne(e.ownerDocument.styleSheets),n=await Na(r,t);return $a(n)}function $n(e){return e.trim().replace(/["']/g,"")}function Ia(e){let t=new Set;function r(n){(n.style.fontFamily||getComputedStyle(n).fontFamily).split(",").forEach(a=>{t.add($n(a))}),Array.from(n.children).forEach(a=>{a instanceof HTMLElement&&r(a)})}return r(e),t}async function Pn(e,t){let r=await Pa(e,t),n=Ia(e);return(await Promise.all(r.filter(a=>n.has($n(a.style.fontFamily))).map(a=>{let i=a.parentStyleSheet?a.parentStyleSheet.href:null;return kt(a.cssText,i,t)}))).join(`
`)}async function In(e,t){let r=t.fontEmbedCSS!=null?t.fontEmbedCSS:t.skipFonts?null:await Pn(e,t);if(r){let n=document.createElement("style"),o=document.createTextNode(r);n.appendChild(o),e.firstChild?e.insertBefore(n,e.firstChild):e.appendChild(n)}}async function va(e,t={}){let{width:r,height:n}=ar(e,t),o=await et(e,t,!0);return await In(o,t),await fr(o,t),Ln(o,t),await yn(o,r,n)}async function vn(e,t={}){let{width:r,height:n}=ar(e,t),o=await va(e,t),a=await Me(o),i=document.createElement("canvas"),s=i.getContext("2d"),c=t.pixelRatio||Cn(),f=t.canvasWidth||r,l=t.canvasHeight||n;return i.width=f*c,i.height=l*c,t.skipAutoScale||_n(i),i.style.width=`${f}`,i.style.height=`${l}`,t.backgroundColor&&(s.fillStyle=t.backgroundColor,s.fillRect(0,0,i.width,i.height)),s.drawImage(a,0,0,i.width,i.height),i}var ur=640,dr=227,Oa=["en","fr","es","de","it"],Pe=new Map;function Da(e){let t="";for(let n=0;n<e.length;n+=32768)t+=String.fromCharCode(...e.subarray(n,n+32768));return btoa(t)}async function tt(e,t="font/woff2"){try{let r=await fetch(e,{mode:"cors"});if(!r.ok)return null;let n=await r.arrayBuffer();return`data:${t};base64,${Da(new Uint8Array(n))}`}catch{return null}}function Dn(e="/assets/card-renderer"){let t=e.replace(/\/+$/,""),r=Pe.get(t);if(r)return r;let n;return n=(async()=>{let[o,a,i,s,c]=await Promise.all([tt(`${t}/fonts/HapticPro-Regular.woff2`,"font/woff2"),tt(`${t}/fonts/HapticPro-Extrabold.woff2`,"font/woff2"),tt(`${t}/fonts/Jali_Greek_Variable_Italic.otf`,"font/otf"),tt(`${t}/fonts/alteredicons.woff2`,"font/woff2"),tt(`${t}/fonts/NotoSansSymbols-circled.woff2`,"font/woff2")]);if(!o&&!a&&!i&&!s&&!c)return Pe.get(t)===n&&Pe.delete(t),Ze(t);let f=[];return o&&f.push(`@font-face{font-family:'HapticPro';src:url('${o}') format('woff2');font-weight:400;font-style:normal;}`),a&&f.push(`@font-face{font-family:'HapticPro';src:url('${a}') format('woff2');font-weight:800;font-style:normal;}`),i&&f.push(`@font-face{font-family:'HapticPro';src:url('${i}') format('opentype');font-weight:400;font-style:italic;}`),s&&f.push(`@font-face{font-family:'alteredicons';src:url('${s}') format('woff2');font-weight:normal;font-style:normal;}`),c&&f.push(`@font-face{font-family:'NotoSansSymbols-circled';src:url('${c}') format('woff2');font-weight:normal;font-style:normal;}`),f.join(`
`)})(),Pe.set(t,n),n.catch(o=>{throw Pe.get(t)===n&&Pe.delete(t),o})}function mr(e){return new Promise((t,r)=>{let n=new Image;n.crossOrigin="anonymous",n.onload=()=>t(n),n.onerror=()=>r(new Error(`Failed to load image: ${e}`)),n.src=e})}var hr=null;function Ua(){if(!hr){let e=new Float32Array(256);for(let t=0;t<256;t++)e[t]=Math.pow(t/255,563/256);hr=e}return hr}function pr(e){if(e<=0)return 0;if(e>=1)return 255;let t=e<=.0031308?12.92*e:1.055*Math.pow(e,1/2.4)-.055;return Math.max(0,Math.min(255,Math.round(t*255)))}function Ha(e){let t=e.getContext("2d");if(!t)return;let r=Ua(),n=t.getImageData(0,0,e.width,e.height),o=n.data;for(let a=0;a<o.length;a+=4){if(o[a+3]===0)continue;let i=r[o[a]],s=r[o[a+1]],c=r[o[a+2]];o[a]=pr(1.3983*i-.3983*s),o[a+1]=pr(s),o[a+2]=pr(-.0429*s+1.0429*c)}t.putImageData(n,0,0)}function Ya(e,t){if(typeof File<"u"&&t instanceof File)return!1;let r=(e.reference??"").trim();if(!r||gt(r)||e.hasCommunityImages)return!1;let n=(e.set?.reference||he(r)).trim();if(!pt(n))return!1;let o=(t.type??"").toLowerCase();return o===""||o==="image/webp"}async function Xa(e,t,r){let n=t.illustrationSource;if(n){if(typeof n=="string"){let c=typeof t.adobeRgbSource=="boolean"?t.adobeRgbSource:He(n);return{img:await mr(n),cleanup:()=>{},adobeRgbSource:c}}let s=URL.createObjectURL(n);try{let c=await mr(s),f=typeof t.adobeRgbSource=="boolean"?t.adobeRgbSource:Ya(e,n);return{img:c,cleanup:()=>URL.revokeObjectURL(s),adobeRgbSource:f}}catch(c){throw URL.revokeObjectURL(s),c}}let o=se(t.locale??e.forge?.lang),a=_t(ze(e,o)),i=[...bt(e,a,{cdnUrl:t.cdnUrl,communityCdnUrl:t.communityCdnUrl,locale:o}),`${r}/img/ALT_OFFICIAL_CARDBACK.png`];for(let s of i)try{let c=await mr(s),f=typeof t.adobeRgbSource=="boolean"?t.adobeRgbSource:He(s);return{img:c,cleanup:()=>{},adobeRgbSource:f}}catch{}throw new Error(`No illustration could be loaded for ${e.reference}`)}function qa(e,t,r=U,n=z){let o=document.createElement("canvas");o.width=r,o.height=n;let a=o.getContext("2d");if(!a)throw new Error("2D canvas context unavailable");let i=e.naturalWidth||e.width||r,s=e.naturalHeight||e.height||n,c=Math.max(r/i,n/s)*(t.zoom/100),f=i*c,l=s*c,d=t.x/100,u=t.y/100,b=(n-l)*u;if(a.fillStyle="#000000",a.fillRect(0,0,r,n),t.flipX){a.save(),a.translate(r,0),a.scale(-1,1);let p=(r-f)*(1-d);a.drawImage(e,p,b,f,l),a.restore()}else{let p=(r-f)*d;a.drawImage(e,p,b,f,l)}return o}function za(e){let t=document.createElement("canvas");t.width=ur,t.height=dr;let r=t.getContext("2d");if(!r)throw new Error("2D canvas context unavailable");let n=e.width,o=Math.round(n*dr/ur),a=Math.round(e.height*.21);return r.drawImage(e,0,a,n,o,0,0,ur,dr),t}function Nt(e,t,r){return new Promise((n,o)=>{e.toBlob(a=>{a?n(a):o(new Error(`Canvas export returned null for ${t}`))},t,r)})}function On(){return new Promise(e=>{typeof requestAnimationFrame=="function"?requestAnimationFrame(()=>e()):setTimeout(e,0)})}async function Un(e,t,r){let n=Ft(t.bgTransform??e.artConfig??e.forge?.bgTransform),o=t.assetWebpQuality??.92,{img:a,cleanup:i,adobeRgbSource:s}=await Xa(e,t,r),c=null,f=null;try{c=qa(a,n,U,z),s&&Ha(c);let l=c.toDataURL("image/png"),d=await Nt(c,"image/webp",o),u;return(e.cardType?.reference??"").trim().toUpperCase()==="HERO"&&(f=za(c),u=await Nt(f,"image/webp",o)),{assetDataUrl:l,assetWebp:d,...u?{heroWebp:u}:{}}}finally{i(),f&&(f.width=0,f.height=0),c&&(c.width=0,c.height=0)}}async function Hn(e,t,r,n,o,a){let i=ze(e,t),s=Ke[i].blackBleed,c=a.sdWebpQuality??.9,f=a.hdJpgQuality??.95,l=document.createElement("div");l.style.cssText=`position:fixed;left:-99999px;top:0;width:${U}px;height:${z}px;overflow:hidden;pointer-events:none;z-index:-1;`;let d=document.createElement("style");d.textContent=Ee,l.appendChild(d);let u=Re(e,{...a,locale:t,assetsBaseUrl:o,illustrationSource:r,bgTransform:{zoom:100,x:50,y:50,flipX:!1},qrNonce:a.qrNonce??!1});u.element.style.width=`${U}px`,u.element.style.height=`${z}px`,l.appendChild(u.element),document.body.appendChild(l);let b=null,p=null;try{await u.ready,"fonts"in document&&document.fonts?.ready&&await document.fonts.ready,u.relayout(),await On(),u.relayout(),await On(),b=await vn(u.element,{width:U,height:z,pixelRatio:1,fontEmbedCSS:n,cacheBust:!1});let T=await Nt(b,"image/webp",c);p=document.createElement("canvas"),p.width=U,p.height=z;let C=p.getContext("2d");if(!C)throw new Error("2D canvas context unavailable");C.fillStyle=s?"#000000":"#ffffff",C.fillRect(0,0,U,z),C.drawImage(b,0,0,U,z);let B=await Nt(p,"image/jpeg",f);return{sdWebp:T,hdJpg:B}}finally{p&&(p.width=0,p.height=0),b&&(b.width=0,b.height=0),u.cleanup(),l.remove()}}async function Yn(e,t={}){let r=(t.assetsBaseUrl??"/assets/card-renderer").replace(/\/+$/,""),n=se(t.locale??e.forge?.lang);await or(r);let o=await Dn(r),{assetDataUrl:a,assetWebp:i,heroWebp:s}=await Un(e,{...t,locale:n},r),{sdWebp:c,hdJpg:f}=await Hn(e,n,a,o,r,t);return{sdWebp:c,hdJpg:f,assetWebp:i,...s?{heroWebp:s}:{}}}async function Xn(e,t={}){let r=(t.assetsBaseUrl??"/assets/card-renderer").replace(/\/+$/,""),n=t.locales?.length?t.locales:Oa;await or(r);let o=await Dn(r),{assetDataUrl:a,assetWebp:i,heroWebp:s}=await Un(e,{...t,locale:n[0]},r),c={},f={};for(let l of n){let{sdWebp:d,hdJpg:u}=await Hn(e,l,a,o,r,t);c[l]=d,f[l]=u}return{sd:c,hd:f,assetWebp:i,...s?{heroWebp:s}:{}}}var Ka="https://cards.alteredcore.org",Wa="/assets/card-renderer",Va=16,ja=500,oe=new Map,$t=new Map,gr=new Map;function br(){if(typeof window>"u")return{};let e=window.AC_CDN_CONFIG,t=window.ALTERED_RENDER_CONFIG;return{...e?.cdnUrl?{cdnUrl:e.cdnUrl}:{},...e?.communityCdnUrl?{communityCdnUrl:e.communityCdnUrl}:{},...e?.cardsApiUrl?{cardsApiUrl:e.cardsApiUrl}:{},...t}}function xr(e,t){return(e&&e.trim()?e:t).replace(/\/+$/,"")}function qn(e){if(Array.isArray(e))return e;if(e&&typeof e=="object"){let t=e;if(Array.isArray(t.cards))return t.cards;if(Array.isArray(t.items))return t.items;if(Array.isArray(t["hydra:member"]))return t["hydra:member"];let r=Object.values(t).filter(n=>!!(n&&typeof n=="object"&&"reference"in n));if(r.length>0)return r}return[]}async function zn(e,t,r){let n=encodeURIComponent(t),o=[`${e}/api/cards/reference/${n}?locale=${r}`,`${e}/api/cards?reference=${n}&locale=${r}`];for(let a of o)try{let i=await fetch(a,{headers:{Accept:"application/json"}});if(!i.ok)continue;let s=await i.json();if(s&&typeof s=="object"&&"reference"in s)return s;let c=qn(s),f=c.find(l=>l.reference===t)??c[0];if(f)return f}catch{}return null}async function Ga(e,t,r){gr.delete(e);let n=$t.get(e)??[];if($t.delete(e),n.length===0)return;let o=[...new Set(n.map(s=>s.ref))],a=new Map;try{let s=await fetch(`${t}/api/cards/batch?locale=${r}`,{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({references:o})});if(s.ok){let c=await s.json();for(let f of qn(c))f?.reference&&a.set(f.reference,f)}}catch{}let i=o.filter(s=>!a.has(s));i.length>0&&await Promise.all(i.map(async s=>{a.set(s,await zn(t,s,r))}));for(let s of n)s.resolve(a.get(s.ref)??null)}function Kn(e,t={}){let r=br(),n=xr(t.apiUrl??r.cardsApiUrl,Ka),o=se(t.locale??r.locale),a=`${n}|${o}|${e}`,i=oe.get(a);if(i)return oe.delete(a),oe.set(a,i),i;let f=((t.fetchMode??r.fetchMode??"batch")==="single"?zn(n,e,o):new Promise((l,d)=>{let u=`${n}|${o}`,b=$t.get(u)??[];b.push({ref:e,resolve:l,reject:d}),$t.set(u,b),gr.has(u)||gr.set(u,setTimeout(()=>void Ga(u,n,o),Va))})).then(l=>(l===null&&oe.get(a)===f&&oe.delete(a),l)).catch(l=>{throw oe.get(a)===f&&oe.delete(a),l});if(oe.size>=ja){let l=oe.keys().next().value;l!==void 0&&oe.delete(l)}return oe.set(a,f),f}var Qa=`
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
`,wr=class extends HTMLElement{static get observedAttributes(){return["ref","locale","collection","mode","api-url","cdn-url","community-cdn-url","assets-url","fetch-mode","eager"]}_card=null;_handle=null;_renderSeq=0;_shadow;constructor(){super(),this._shadow=this.attachShadow({mode:"open"})}get ref(){return this.getAttribute("ref")??""}set ref(t){this.setAttribute("ref",t)}get locale(){return se(this.getAttribute("locale")??br().locale)}set locale(t){this.setAttribute("locale",t)}get mode(){return(this.getAttribute("mode")??"").trim().toLowerCase()}set mode(t){this.setAttribute("mode",t)}get card(){return this._card}set card(t){this._card=t,this.isConnected&&this.render()}connectedCallback(){this.render()}disconnectedCallback(){this.disposeHandle()}attributeChangedCallback(){this.isConnected&&this.render()}disposeHandle(){this._handle&&(this._handle.cleanup(),this._handle=null)}ensureShadowStyles(t){if(Lt(document,t),!this._shadow.querySelector("style[data-ac-wc]")){let r=document.createElement("style");r.setAttribute("data-ac-wc","true"),r.textContent=`${Ze(t)}
${Ee}
${Qa}`,this._shadow.appendChild(r)}if(!this._shadow.querySelector(`#${ye}`)){let r=nr(document,ye);r.setAttribute("data-ac-wc","true"),this._shadow.appendChild(r)}}clearShadowContent(){for(let t of[...this._shadow.childNodes])t instanceof Element&&t.hasAttribute("data-ac-wc")||this._shadow.removeChild(t)}markReady(t=""){if(this.dataset.ready="true",!this.querySelector("canvas[data-ac-ready]")){let r=document.createElement("canvas");r.width=1,r.height=1,r.hidden=!0,r.setAttribute("aria-hidden","true"),r.dataset.acReady="true",this.appendChild(r)}this.dispatchEvent(new CustomEvent("card-rendered",{detail:{reference:this.ref,frameType:t},bubbles:!0}))}renderQrCodeOnly(t,r,n,o){let a=document.createElement("div");a.className="ac-wc-prebuilt";let i=document.createElement("img");i.className="ac-wc-prebuilt-img",i.alt=q(t.name,r)||t.reference,i.crossOrigin="anonymous",this.hasAttribute("eager")&&i.setAttribute("fetchpriority","high");let s=(t.hasCommunityImages?Kt(t.reference,{locale:r,cdnUrl:n,communityCdnUrl:o,hasCommunityImages:!0,imageVersion:t.imageVersion}):q(t.imagePath,r))||Kt(t.reference,{locale:r,cdnUrl:n,communityCdnUrl:o,hasCommunityImages:t.hasCommunityImages,imageVersion:t.imageVersion}),c=Ce(t),f=Tt(t.reference,c,!1),{size:l,path:d}=Rt(f),u=document.createElement("div");u.className="ac-card-qr",u.innerHTML=`<svg viewBox="0 0 ${l} ${l}" xmlns="http://www.w3.org/2000/svg"><path d="${d}" fill="#000000"/></svg>`;let b=()=>this.markReady("qrcode");i.addEventListener("load",b,{once:!0}),i.addEventListener("error",b,{once:!0}),i.src=s,a.appendChild(i),a.appendChild(u),this.clearShadowContent(),this._shadow.appendChild(a)}async render(){let t=++this._renderSeq,r=br(),n=xr(this.getAttribute("assets-url")??r.assetsBaseUrl,Wa),o=xr(this.getAttribute("cdn-url")??r.cdnUrl,ht),a=this.getAttribute("community-cdn-url")??r.communityCdnUrl,i=this.getAttribute("api-url")??r.cardsApiUrl,s=this.locale;this.ensureShadowStyles(n),delete this.dataset.ready,this.disposeHandle();let c=this._card,f=this.ref.trim();if(!c||f&&c.reference!==f){if(!f){this.clearShadowContent();return}this.clearShadowContent();let d=document.createElement("div");if(d.className="ac-wc-loading",this._shadow.appendChild(d),c=await Kn(f,{apiUrl:i,locale:s,fetchMode:this.getAttribute("fetch-mode")??void 0}),t!==this._renderSeq||!this.isConnected)return;c||(c={reference:f})}if(this.mode==="qrcode"){this.renderQrCodeOnly(c,s,o,a);return}let l=Re(c,{locale:s,assetsBaseUrl:n,cdnUrl:o,communityCdnUrl:a,eager:this.hasAttribute("eager")});if(t!==this._renderSeq||!this.isConnected){l.cleanup();return}this._handle=l,this.clearShadowContent(),this._shadow.appendChild(l.element),await l.ready,!(t!==this._renderSeq||!this.isConnected)&&this.markReady(l.element.dataset.frameType??"")}};function Cr(e="altered-card"){typeof customElements<"u"&&!customElements.get(e)&&customElements.define(e,wr)}var Wn={version:"1.0.0",init(e={}){typeof window<"u"&&(window.ALTERED_RENDER_CONFIG={...window.ALTERED_RENDER_CONFIG,...e}),Cr()},render(e,t={}){return Re(e,t)},mount(e,t,r={}){let n=Re(t,r);return e.replaceChildren(n.element),n},async mountFromApi(e,t,r={}){let n=await Kn(t,{apiUrl:r.apiUrl,locale:r.locale})??{reference:t},o=Re(n,r);return e.replaceChildren(o.element),o},exportImages(e,t={}){return Yn(e,t)},exportLocales(e,t={}){return Xn(e,t)},DEFAULT_ART_CONFIG:yr,communitySetLogoUrl:xt,isAdobeRgbCdnSet:pt,pickCanonicalCommon:Er,toCardRenderDataFromApi:Rr};typeof window<"u"&&(window.AlteredRender=Wn,Cr());})();
