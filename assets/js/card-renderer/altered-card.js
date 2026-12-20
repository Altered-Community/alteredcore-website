"use strict";(()=>{var ae=Object.freeze({zoom:100,x:50,y:50,flipX:!1});var Mr=ae;function kr(e,t){let r=(e??[]).filter(o=>{let a=o?.rarityReference?.trim().toUpperCase();return a==="C"||a==="COMMON"});if(r.length===0)return null;let n=t?.setReference??"";if(n){let o=r.find(a=>a.setReference===n&&a.productReference==="B"&&!a.reprintOf)??r.find(a=>a.setReference===n);if(o)return o}return r.find(o=>o.productReference==="B"&&!o.reprintOf)??r[0]??null}function $r(e,t,r,n){let o=e?.family??{},a=e?.print,i=(t?.cardTypes??[]).find(l=>l.reference===o.cardTypeReference),s=new Map((t?.cardSubTypes??[]).map(l=>[l.reference,l])),c=e?.artist?.nickName??"";return{reference:a?.reference??"",name:o.name??{},faction:{code:a?.factionReference??""},cardType:{reference:o.cardTypeReference??"",...i?.name?{name:i.name}:{}},cardSubTypes:(o.subTypes??[]).map(l=>{let f=s.get(l);return f?.name?{reference:l,name:f.name}:{reference:l}}),cardRarity:{reference:a?.rarityReference??"C"},mainCost:a?.mainCost??null,recallCost:a?.recallCost??null,forestPower:a?.forestPower??null,mountainPower:a?.mountainPower??null,oceanPower:a?.oceanPower??null,reserve:a?.reserve??null,permanent:a?.permanent??null,mainEffect:e?.mainEffect??{},echoEffect:e?.echoEffect??{},flavorText:o.flavorText??{},collectorNumberFormatted:a?.collectorNumberFormatted??null,artists:c?[{name:c}]:[],hasCommunityImages:a?.hasCommunityImages,imageVersion:a?.imageVersion,artConfig:n??a?.artConfig??null,set:r?{reference:r.reference,name:r.name,hasLogo:r.hasLogo,logoVersion:r.logoVersion,logoExtension:r.logoExtension??void 0}:{reference:a?.setReference??""}}}var Ct="https://cdn.alteredcore.org",To=["en","fr","es","de","it"],Ir=new Set(["CORE","COREKS","ALIZE","BISE","CYCLONE","EOLE"]),Ao=/(?:^|\/)(?:illustrations|cards\/assets)\/([A-Z0-9]+)\/[^/?#]+\.webp(?:[?#]|$)/i;function yt(e){return!!(e&&Ir.has(e.trim().toUpperCase()))}function Ke(e){if(!e||/^data:|^blob:/i.test(e)||/\/community\//i.test(e))return!1;let t=Ao.exec(e);return t?Ir.has(t[1].toUpperCase()):!1}var Lo={en:"en_US",fr:"fr_FR",es:"es_ES",de:"de_DE",it:"it_IT"};function ie(e){let t=(e??"en").trim().toLowerCase().slice(0,2);return To.includes(t)?t:"en"}function q(e,t="en"){if(e==null)return"";if(typeof e=="string")return e;let r=ie(t),n=Lo[r];return e[r]||e[n]||e.en||e.en_US||Object.values(e).find(o=>typeof o=="string"&&o.length>0)||""}var Pr=/^((?:ALT|FAN)_([A-Z0-9]+)_[A-Z]+_[A-Z]{2}_\d+)_U(?:_\d+)?$/i;function ce(e){return e.trim().split("_")[1]??""}function Nr(e){return e.trim().split("_")[3]??""}function Xe(e){return e.trim().toUpperCase().startsWith("FAN_")}function Fo(e){return Pr.test(e.trim())}function So(e){return Pr.exec(e.trim())?.[1]??null}function Bo(e){return e.trim().replace(/_U_\d+$/i,"_U")}function vr(e){switch(/_([CRUE])\d*(?:_\d+)?$/i.exec(e.trim())?.[1]?.toUpperCase()){case"R":return"RARE";case"U":return"UNIQUE";case"E":return"EXALTED";default:return"COMMON"}}function Et(e,t){let r=typeof t=="number"&&Number.isFinite(t)&&t>0?Math.floor(t):0;return r>0?`${e}?v=${r}`:e}function Jt(e){return(e?.trim()||Ct).replace(/\/+$/,"")}function Rt(e={}){return(e.communityCdnUrl?.trim()||e.cdnUrl?.trim()||Ct).replace(/\/+$/,"")}function G(e){let t=e.trim();return!t||t==="."||t===".."||t.includes("..")||/[\\/]/.test(t)?null:encodeURIComponent(t)}function er(e,t={}){let r=e.trim().toUpperCase(),n=G(ie(t.locale)),o=G(ce(r)),a=G(r);if(!n||!o||!a)return"";if(Xe(r)||t.hasCommunityImages){let s=Rt(t);return Et(`${s}/community/cards/${n}/${o}/${a}.webp`,t.imageVersion)}return`${Jt(t.cdnUrl)}/cards/${n}/${o}/${a}.webp`}function Mo(e,t="T1",r={}){let n=e.trim(),o=So(n);if(!o)return[];let a=o.toUpperCase(),i=ce(a).toUpperCase(),s=G(i),c=G(a),l=G(t.trim().toUpperCase());if(!s||!c||!l)return[];let f=Xe(a),u=[];if(f||r.hasCommunityImages){let d=Rt(r);u.push(Et(`${d}/community/cards/assets/${s}/${c}_U.webp`,r.imageVersion))}if(!f){let d=Jt(r.cdnUrl);if(u.push(`${d}/illustrations/${s}/${c}_U_FRAMELESS_${l}.webp`),i==="COREKS"){let x=G(a.replace("_COREKS_","_CORE_"));x&&u.push(`${d}/illustrations/CORE/${x}_U_FRAMELESS_${l}.webp`)}u.push(`${d}/cards/assets/${s}/${c}_U.webp`)}return u}function wt(e,t="T1",r={}){let n=(e.reference??"").trim(),o=(e.set?.reference||ce(n)).trim(),a=Xe(n),i=a||(r.hasCommunityImages??e.hasCommunityImages??!1),s=r.imageVersion??e.imageVersion??0,c=Rt(r),l=Jt(r.cdnUrl),f=[];if(i&&n&&o){let d=Bo(n).toUpperCase(),x=G(o.toUpperCase()),p=G(d);x&&p&&f.push(Et(`${c}/community/cards/assets/${x}/${p}.webp`,s))}if(!a){if(Fo(n)){let d=t==="T1"?["T1"]:[t,"T1"];for(let x of d){let p=Mo(n,x,{cdnUrl:r.cdnUrl,communityCdnUrl:r.communityCdnUrl,hasCommunityImages:!1});for(let y of p)x!==d[d.length-1]&&y.includes("/cards/assets/")||f.includes(y)||f.push(y)}}else if(n&&o){let d=n.toUpperCase(),x=o.toUpperCase(),p=d.split("_"),y=p.length>=6?`${p.slice(0,5).join("_")}_${p[5].charAt(0)}`:d,_=G(x),T=G(d),L=G(y);if(_&&T&&L){if(f.push(`${l}/illustrations/${_}/${L}_FRAMELESS_${t}.webp`),x==="COREKS"){let S=G(y.replace("_COREKS_","_CORE_"));S&&f.push(`${l}/illustrations/CORE/${S}_FRAMELESS_${t}.webp`)}if(t!=="T1"&&(f.push(`${l}/illustrations/${_}/${L}_FRAMELESS_T1.webp`),x==="COREKS")){let S=G(y.replace("_COREKS_","_CORE_"));S&&f.push(`${l}/illustrations/CORE/${S}_FRAMELESS_T1.webp`)}f.push(`${l}/cards/assets/${_}/${T}.webp`)}}}if(Array.isArray(e.assets))for(let d of e.assets)typeof d=="string"&&d.length>0&&!f.includes(d)&&f.push(d);let u=q(e.imagePath,r.locale);return u&&!f.includes(u)&&f.push(u),[...new Set(f)]}function Tt(e,t={}){let r=e?.reference?.trim().toUpperCase(),n=t.setHasLogo??e?.hasLogo??!1;if(!r||!n)return null;let o=G(r);if(!o)return null;let a=(t.setLogoExtension?.trim()||e?.logoExtension?.trim()||"svg").replace(/^\./,"").toLowerCase(),i=/^[a-z0-9]{1,8}$/.test(a)?a:"svg",s=t.setLogoVersion??e?.logoVersion??0,c=Rt(t);return Et(`${c}/community/assets/logos/${o}.${i}`,s)}var K="/assets/card-renderer",Or="https://cards.alteredcore.org",Qe="http://www.w3.org/2000/svg",Dr="1.3983 -0.3983 0 0 0  0 1 0 0 0  0 -0.0429 1.0429 0 0  0 0 0 1 0",Ur=["en","fr","es","de","it"],Hr=/^\s*#?\[{1,2}(?:Completed|Accomplie|Completada|Vollbracht|Eseguita)\]{1,2}/i,Ze=[{family:"HapticPro",weight:"400",style:"normal",woff2:"HapticPro-Regular.woff2",ttf:"HapticPro-Regular.ttf",format:"woff2",mime:"font/woff2",loadSpec:"400 24px HapticPro"},{family:"HapticPro",weight:"800",style:"normal",woff2:"HapticPro-Extrabold.woff2",ttf:"HapticPro-Extrabold.ttf",format:"woff2",mime:"font/woff2",loadSpec:"800 24px HapticPro"},{family:"HapticPro",weight:"400",style:"italic",woff2:"Jali_Greek_Variable_Italic.otf",format:"opentype",mime:"font/otf",loadSpec:"italic 400 24px HapticPro"},{family:"alteredicons",weight:"normal",style:"normal",woff2:"alteredicons.woff2",format:"woff2",mime:"font/woff2",loadSpec:"24px alteredicons"}];function J(e,t){let r=e?.trim();return(r||t).replace(/\/+$/,"")}var ko=/^(?:https?:\/\/|\/|\.\/|\.\.\/)/i;function Ee(e,t=K){let r=J(e,t);return/[\u0000-\u001f\u007f]/.test(r)||!ko.test(r)?t:r.replace(/\\/g,"\\\\").replace(/'/g,"\\'").replace(/\(/g,"\\(").replace(/\)/g,"\\)")}var $o={"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"};function te(e){return e.replace(/[&<>"']/g,t=>$o[t])}function Je(e){return e.split(/  |\r?\n/)}var Me=class{constructor(t){this.maxSize=t}map=new Map;get(t){let r=this.map.get(t);if(r!==void 0)return this.map.delete(t),this.map.set(t,r),r}set(t,r){if(this.map.delete(t),this.map.size>=this.maxSize){let n=this.map.keys().next().value;n!==void 0&&this.map.delete(n)}this.map.set(t,r)}delete(t){return this.map.delete(t)}clear(){this.map.clear()}};var qr={R:{glyph:"\uE024",scale:1,title:"Reserve"},J:{glyph:"\uE026",scale:.88,title:"Play"},H:{glyph:"\uE023",scale:.96,title:"Hand"},T:{glyph:"\uE027",scale:.98,title:"Exhaust"},D:{glyph:"\uE029",scale:1.12,title:"Discard from Reserve"},O:{glyph:"\uE02D",scale:.96,title:"Ocean"},M:{glyph:"\uE025",scale:.96,title:"Mountain"},V:{glyph:"\uE037",scale:.96,title:"Forest"},I:{glyph:"\uE02F",scale:.96,title:"Support ability"}},zr="\uE02E",Yr={0:"\uE022",1:"\uE01B",2:"\uE01A",3:"\uE019",4:"\uE020",5:"\uE01C",6:"\uE01E",7:"\uE01D",8:"\uE01F",9:"\uE021",X:"\uE02C"},Io=.87,Po=/\[\[(.*?)\]\]|\[\]|\[(.*?)\]|\{([A-Za-z0-9])\}|[()#]/g,No=new Set(["fleeting","fleeting_char","fleeting_cha_p","anchored","anchored_fs","anchored_cha_p","asleep","asleep_cha_p","fugace","fugaces","ancr\xE9","ancr\xE9e","ancr\xE9s","ancr\xE9es","endormi","endormie","endormis","endormies","fugacidad","anclaje","sue\xF1o","verg\xE4nglich","verg\xE4ngliche","verankert","schlafend","fugaci","ancorato","dormiente"]);function vo(e){return No.has(e.trim().normalize("NFC").toLowerCase())}var Oo=36,Do=55;function rr(e){return e.replace(/#/g,"").replace(/\{[A-Za-z0-9]\}/g,"X").replace(/\[\]/g,"").replace(/\r?\n| {2,}/g," ").trim().length}function et(e){if(!e?.trim())return{main:"",completed:""};let t=Je(e),r=t.findIndex(n=>Hr.test(n));return r===-1?{main:e,completed:""}:{main:t.slice(0,r).join(`
`).trim(),completed:t.slice(r).join(`
`).trim()}}function ke(e,t){if(!e?.trim())return[];let r=t?.normalizeEmDash?e.replace(/—/g,"-"):e,n=(r.match(/#/g)??[]).length,o=n>=2&&n%2===0,a=t?.icons??qr,i=!1;return Je(r).map(s=>{let c=Uo(s,i,o,a);return i=c.gold,c.parts}).filter(s=>s.some(c=>c.kind!=="text"||c.text.trim().length>0))}function nr(e){let t=new Map,r=0,n=-1;for(let o=0;o<e.length;o++){let a=e[o];if(a==="(")r===0&&(n=o),r++;else if(a===")"&&r>0&&(r--,r===0&&n!==-1)){let i=e.slice(n+1,o).replace(/#/g,"").replace(/\[\]/g," ").replace(/\[|\]/g,"").replace(/\{[A-Za-z0-9]\}/g,"X").trim();(/\s/.test(i)||i.length>=12)&&t.set(n,o),n=-1}}return t}function Uo(e,t=!1,r=!1,n=qr){let o=[],a=nr(e),i=0,s=-1,c=r?t:!1,l=(u,d={})=>{if(!u)return;let x=s!==-1,p={...d,...i>0||x?{italic:!0}:{},...x?{reminder:!0}:{},...c?{gold:!0}:{}},y=o[o.length-1];y?.kind==="text"&&Ho(y,p)?y.text+=u:o.push({kind:"text",text:u,...p})},f=0;for(let u of e.matchAll(Po)){let d=u.index??0;l(e.slice(f,d)),f=d+u[0].length;let[x,p,y,_]=u,T=s!==-1;if(p!==void 0)l(p,{bold:!0,underline:!0});else if(x==="[]")l(" ");else if(y!==void 0)l(y,vo(y)?{bold:!0,underline:!0}:{bold:!0});else if(x==="#")c?c=!1:r||e.indexOf("#",f)!==-1?c=!0:l("#");else if(_!==void 0){let L=_.toUpperCase(),S=n[L];S?o.push({kind:"icon",...S,...c?{gold:!0}:{},...T?{reminder:!0}:{}}):Yr[L]?o.push({kind:"number",glyph:Yr[L],text:L,...c?{gold:!0}:{},...T?{reminder:!0}:{}}):l(_,{bold:!0})}else if(x==="("){let L=a.get(d);L!==void 0?(s=L,i++,l("(")):(l("("),i++)}else s===d?(l(")"),i=Math.max(0,i-1),s=-1):(i=Math.max(0,i-1),l(")"))}return l(e.slice(f)),{parts:o,gold:r?c:!1}}function Ho(e,t){return!!e.bold==!!t.bold&&!!e.italic==!!t.italic&&!!e.underline==!!t.underline&&!!e.gold==!!t.gold&&!!e.reminder==!!t.reminder}function Yo(e){let t=e[0];return t?.kind==="text"&&/^\s*•/.test(t.text)}function At(e,t){let r=t?.lineTag??"span",n=t?.lineClass??(r==="span"?"ac-card-line":"");return e.map(o=>{let a=n?Yo(o)?`${n} is-bullet`:n:"",i=a?` class="${a}"`:"";return`<${r}${i}>${o.map(qo).join("")}</${r}>`}).join("")}function qo(e){if(e.kind==="icon"){let r=te(e.title),n=["glyph",e.reminder&&"rem",e.gold&&"gold"].filter(Boolean).join(" "),o=Number(e.scale),a=Number.isFinite(o)?e.reminder?+(o*Io).toFixed(3):o:1;return`<span class="${n}" role="img" style="font-size:${a}em" aria-label="${r}" title="${r}">${te(e.glyph)}</span>`}if(e.kind==="number")return`<span class="${["num",e.reminder&&"rem",e.gold&&"gold"].filter(Boolean).join(" ")}" role="img" aria-label="${te(e.text)}">${te(e.glyph)}</span>`;let t=[e.bold&&"b",e.italic&&"i",e.reminder&&"rem",e.underline&&"u",e.gold&&"gold"].filter(Boolean).join(" ");return`<span${t?` class="${t}"`:""}>${te(e.text)}</span>`}function or(e){return e.reduce((r,n)=>r+n.reduce((o,a)=>o+(a.kind==="text"?a.text.length:1),0),0)+Math.max(0,e.length-1)}function tt(e,t="en"){return e?(Array.isArray(e)?e:[e]).map(n=>q(n,t)).filter(Boolean).join("  "):""}function tr(e,t,r){return r.reduce((n,[o,a])=>e>=o?a:n,t)}function Wr(e,t=1,r=31,n=!1){if(n){let i=e+Math.max(0,t-1)*18,s=tr(i,29,[[95,26],[135,24],[175,22],[220,20],[270,18]]);return Math.min(r,s)}let o=e+Math.max(0,t-3)*Oo,a=tr(o,31,[[210,28],[290,26],[370,24],[460,21],[560,19],[680,17]]);return Math.min(r,a)}function Vr(e,t=1){let r=e+Math.max(0,t-2)*Do;return tr(r,25,[[120,22],[180,19],[250,16],[330,14]])}var U=744,Y=1039,jr=["AX","BR","LY","MU","OR","YZ","NE"],Jr=/_(?:OR_85|BR_105|AX_130)_C(?:_\d+)?$/i,zo=4,Gr={axiom:"AX",ax:"AX",bravos:"BR",br:"BR",lyra:"LY",ly:"LY",muna:"MU",mu:"MU",ordis:"OR",or:"OR",yzmir:"YZ",yz:"YZ","no faction":"NE",neutral:"NE",neutre:"NE",ne:"NE"},Wo={AX:"Axiom",BR:"Bravos",LY:"Lyra",MU:"Muna",OR:"Ordis",YZ:"Yzmir",NE:""},en=new Set(["ALIZE","BISE","CORE","COREKS","CYCLONE","DUSTER","EOLE","FUGUE"]),Kr={landmark:{en:"(Play me in your Landmarks. I can't gain Fleeting.)",fr:"(Jouez-moi dans vos Rep\xE8res. Je ne peux pas gagner Fugace.)",es:"(Ju\xE9game en tus hitos. No puedo ganar Fugacidad.)",de:"(Spiele mich in deinen Wahrzeichen-Bereich. Ich kann nicht Verg\xE4nglich erhalten.)",it:"(Giocami nei tuoi Fulcri. Non posso ottenere Fugace.)"},expedition:{en:"(Play me in one of your Expeditions. If my Expedition moves forward, I go to Reserve at Rest.)",fr:"(Jouez-moi dans l'une de vos Exp\xE9ditions. Si mon Exp\xE9dition avance, je vais en R\xE9serve au Repos.)",es:"(Ju\xE9game en una de tus expediciones. Si mi expedici\xF3n avanza, voy a la reserva agotado.)",de:"(Spiele mich in eine deiner Expeditionen. Wenn meine Expedition vorr\xFCckt, gehe ich ersch\xF6pft in die Reserve.)",it:"(Giocami in una delle tue spedizioni. Se la mia spedizione avanza, vado nella Riserva esaurito.)"},feat:{en:"(Play me in your Landmarks. I can't gain Fleeting. Complete me to unlock my last effect.)",fr:"(Jouez-moi dans vos Rep\xE8res. Je ne peux pas gagner Fugace. Accomplissez-moi pour d\xE9bloquer mon dernier effet.)",es:"(Ju\xE9game en tus hitos. No puedo ganar Fugacidad. Compl\xE9tame para desbloquear mi \xFAltimo efecto.)",de:"(Spiele mich in deinen Wahrzeichen-Bereich. Ich kann nicht Verg\xE4nglich erhalten. Vollbringe mich, um meinen letzten Effekt freizuschalten.)",it:"(Giocami nei tuoi Fulcri. Non posso ottenere Fugace. Eseguimi per sbloccare il mio ultimo effetto.)"},token_landmark:{en:"(I'm created in Landmarks by other cards. If I would go anywhere else, remove me from the game.)",fr:"(Je suis cr\xE9\xE9 dans les Rep\xE8res par d'autres cartes. Si je vais dans une autre zone, retirez-moi du jeu.)",es:"(Soy creado en los hitos por otras cartas. Si fuera a ir a cualquier otra zona, ret\xEDrame del juego.)",de:"(Ich werde von anderen Karten im Wahrzeichen-Bereich erschaffen. Falls ich woanders hingehen w\xFCrde, entferne mich aus dem Spiel.)",it:"(Vengo creato nei Fulcri da altre carte. Se dovessi andare altrove, rimuovimi dal gioco.)"}};function tn(e,t){return Kr[e][t]??Kr[e].en}var Xr={en:{reserve:"RESERVE",landmarks:"LANDMARKS"},fr:{reserve:"R\xC9SERVE",landmarks:"REP\xC8RES"},es:{reserve:"RESERVA",landmarks:"HITOS"},de:{reserve:"RESERVE",landmarks:"WAHRZEICHEN"},it:{reserve:"RISERVA",landmarks:"FULCRI"}};function rn(e){return Xr[e]??Xr.en}function Lt(e){let t=e.faction?.code?.trim().toUpperCase();if(t&&jr.includes(t))return t;let r=e.faction?.name?.trim().toLowerCase();if(r&&Gr[r])return Gr[r];let n=Nr(e.reference??"").toUpperCase();return jr.includes(n)?n:"AX"}function we(e){let t=(e.cardRarity?.reference??e.rarity?.reference??vr(e.reference??"")).trim().toUpperCase();return t==="RARE"||t==="R"||t==="R1"||t==="R2"?"RARE":t==="EXALTED"||t==="E"?"EXALTED":t==="UNIQUE"||t==="U"?"UNIQUE":"COMMON"}function $e(e){return(e.cardType?.reference??"").trim().toUpperCase()}function nn(e,t){let r=t.toUpperCase();return(e.cardSubTypes??[]).some(n=>(n.reference??"").trim().toUpperCase()===r)}function Vo(e){return/_R2(?:_|$)/i.test(e.trim())}function on(e){let t=$e(e);return(t==="PERMANENT"||t==="LANDMARK_PERMANENT")&&nn(e,"FEAT")}function ar(e){let t=$e(e);return t==="EXPEDITION_PERMANENT"||(t==="PERMANENT"||t==="LANDMARK_PERMANENT")&&nn(e,"EXPEDITION")}function Qr(e){let t=$e(e);return!ar(e)&&!on(e)&&(t==="PERMANENT"||t==="LANDMARK_PERMANENT")}function jo(e){return $e(e)==="TOKEN"&&typeof e.recallCost=="number"&&Number.isFinite(e.recallCost)&&e.recallCost>0}function Ie(e,t="en"){let r=e.forge?.frameType;if(r&&Object.hasOwn(nt,r))return r;let n=$e(e),o=Lt(e),a=we(e),i=q(e.mainEffect,t),s=rr(i),c=ke(i).length,l=tt(e.echoEffect,t).trim().length>0,f=s>=200||c>=zo,u=l?f?2:1:f?4:3,d=s>=155||c>=3,x=l?d?2:1:d?4:3;if(n==="HERO")return"hero_c_1";if(n==="TOKEN_LANDMARK_PERMANENT")return o==="NE"?"tok_ne_perm":"tok_perm";if(n==="TOKEN_MANA")return"tok_mana";if(n==="TOKEN"){if(jo(e))return s>=70||c>=2?"tok_recall_2":"tok_recall_1";let y=s>=100||c>=3;return o==="NE"?y?"tok_ne_2":"tok_ne_1":y?"tok_c_2":"tok_c_1"}if(a==="UNIQUE")return`char_u_${u}`;if(on(e)){let y=et(i),_=rr(y.main),T=ke(y.main).length,L=_>=135||T>=3?2:1;return a==="EXALTED"?`feat_e_${L}`:a==="RARE"?Vo(e.reference??"")?`feat_r_oof_${L}`:`feat_r_${L}`:`feat_c_${L}`}if(a==="EXALTED")return Qr(e)?!l&&(o==="AX"||o==="OR")?`perm_e_${x}`:`perm_r_${x}`:ar(e)?`expperm_r_${x}`:n==="SPELL"?`spell_e_${u}`:`char_e_${u}`;let p=a==="RARE"?"r":"c";return ar(e)?`expperm_${p}_${x}`:Qr(e)?`perm_${p}_${x}`:n==="SPELL"?`spell_${p}_${u}`:`char_${p}_${u}`}function rt(e){return e.startsWith("tok_")?"T1":e.endsWith("_2")?"T2":e.endsWith("_3")?"T3":e.endsWith("_4")?"T4":"T1"}var z={category:"character",cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8},re={category:"spell",cardNameY:7.95,cardTypeY:12.1,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8},ne={category:"landpermanent",showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentReminderKind:"landmark",effectsX:8,maxEffectPx:27},he={category:"exppermanent",showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentReminderKind:"expedition",effectsX:8,maxEffectPx:27},ge={category:"feat",showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentReminderKind:"feat",effectsX:8,boxBottom:81.7,hasEchoBox:!0,maxEffectPx:27},Re={category:"token",blackBleed:!0,cardNameY:7.95,cardTypeY:12.1,showMainCost:!1,showHeroStats:!1,effectsX:8,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},Zr={category:"token",blackBleed:!0,cardNameY:58.1,cardTypeY:62.3,showMainCost:!1,showRecallCost:!1,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"token_landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},nt={char_c_1:{...z,blackBleed:!0,boxTop:61.2,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},char_c_2:{...z,blackBleed:!0,boxTop:53.6,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},char_c_3:{...z,blackBleed:!0,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},char_c_4:{...z,blackBleed:!0,boxTop:61.3,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},char_r_1:{...z,blackBleed:!1,boxTop:61.2,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},char_r_2:{...z,blackBleed:!1,boxTop:53.6,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},char_r_3:{...z,blackBleed:!1,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},char_r_4:{...z,blackBleed:!1,boxTop:61.3,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},char_u_1:{...z,blackBleed:!1,boxTop:61.1,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},char_u_2:{...z,blackBleed:!1,boxTop:53,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},char_u_3:{...z,blackBleed:!1,boxTop:69.5,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},char_u_4:{...z,blackBleed:!1,boxTop:62.7,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},char_e_1:{...z,blackBleed:!1,boxTop:61.4,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},char_e_2:{...z,blackBleed:!1,boxTop:53.8,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},char_e_3:{...z,blackBleed:!1,boxTop:69.1,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},char_e_4:{...z,blackBleed:!1,boxTop:61.6,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},perm_c_1:{...ne,blackBleed:!0,cardNameY:51.2,cardTypeY:55.45,permanentTextY:64.4,permanentTextColor:"#000000",boxTop:68.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0},perm_c_2:{...ne,blackBleed:!0,cardNameY:43.9,cardTypeY:48.1,permanentTextY:57.3,permanentTextColor:"#000000",boxTop:61.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0},perm_c_3:{...ne,blackBleed:!0,cardNameY:58.1,cardTypeY:62.3,permanentTextY:72.85,permanentTextColor:"#000000",boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,compactNarrow:!0},perm_c_4:{...ne,blackBleed:!0,cardNameY:51.2,cardTypeY:55.45,permanentTextY:64.4,permanentTextColor:"#000000",boxTop:69,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},perm_r_1:{...ne,blackBleed:!1,cardNameY:51.2,cardTypeY:55.45,permanentTextY:64.4,permanentTextColor:"#000000",boxTop:68.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0},perm_r_2:{...ne,blackBleed:!1,cardNameY:43.9,cardTypeY:48.1,permanentTextY:57.3,permanentTextColor:"#000000",boxTop:61.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0},perm_r_3:{...ne,blackBleed:!1,cardNameY:58.1,cardTypeY:62.3,permanentTextY:72.85,permanentTextColor:"#000000",boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,compactNarrow:!0},perm_r_4:{...ne,blackBleed:!1,cardNameY:51.2,cardTypeY:55.45,permanentTextY:64.4,permanentTextColor:"#000000",boxTop:69,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},perm_e_1:{...ne,blackBleed:!1,cardNameY:58.1,cardTypeY:62.3,permanentTextY:72.7,permanentTextColor:"#FFFFFF",boxTop:77.4,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,bakedFugueLogo:!0,compactNarrow:!0},perm_e_2:{...ne,blackBleed:!1,cardNameY:51.2,cardTypeY:55.45,permanentTextY:64.4,permanentTextColor:"#FFFFFF",boxTop:69,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,bakedFugueLogo:!0},perm_e_3:{...ne,blackBleed:!1,cardNameY:58.1,cardTypeY:62.3,permanentTextY:72.7,permanentTextColor:"#FFFFFF",boxTop:77.4,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,bakedFugueLogo:!0,compactNarrow:!0},perm_e_4:{...ne,blackBleed:!1,cardNameY:51.2,cardTypeY:55.45,permanentTextY:64.4,permanentTextColor:"#FFFFFF",boxTop:69,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,bakedFugueLogo:!0},expperm_c_1:{...he,blackBleed:!0,cardNameY:51.2,cardTypeY:55.45,permanentTextY:64.4,permanentTextColor:"#000000",boxTop:68.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0},expperm_c_2:{...he,blackBleed:!0,cardNameY:43.9,cardTypeY:48.1,permanentTextY:57.3,permanentTextColor:"#000000",boxTop:61.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0},expperm_c_3:{...he,blackBleed:!0,cardNameY:58.1,cardTypeY:62.3,permanentTextY:72.85,permanentTextColor:"#000000",boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,compactNarrow:!0},expperm_c_4:{...he,blackBleed:!0,cardNameY:51.2,cardTypeY:55.45,permanentTextY:64.4,permanentTextColor:"#000000",boxTop:69,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},expperm_r_1:{...he,blackBleed:!1,cardNameY:51.2,cardTypeY:55.45,permanentTextY:64.4,permanentTextColor:"#000000",boxTop:68.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0},expperm_r_2:{...he,blackBleed:!1,cardNameY:43.9,cardTypeY:48.1,permanentTextY:57.3,permanentTextColor:"#000000",boxTop:61.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0},expperm_r_3:{...he,blackBleed:!1,cardNameY:58.1,cardTypeY:62.3,permanentTextY:72.85,permanentTextColor:"#000000",boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,compactNarrow:!0},expperm_r_4:{...he,blackBleed:!1,cardNameY:51.2,cardTypeY:55.45,permanentTextY:64.4,permanentTextColor:"#000000",boxTop:69,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},feat_c_1:{...ge,blackBleed:!0,cardNameY:51.2,cardTypeY:55.45,permanentTextY:64.4,permanentTextColor:"#000000",boxTop:68.9,effectsColor:"#000000"},feat_c_2:{...ge,blackBleed:!0,cardNameY:43.9,cardTypeY:48.1,permanentTextY:57.3,permanentTextColor:"#000000",boxTop:61.9,effectsColor:"#000000"},feat_r_1:{...ge,blackBleed:!1,cardNameY:51.2,cardTypeY:55.45,permanentTextY:64.4,permanentTextColor:"#000000",boxTop:68.9,effectsColor:"#000000"},feat_r_2:{...ge,blackBleed:!1,cardNameY:43.9,cardTypeY:48.1,permanentTextY:57.3,permanentTextColor:"#000000",boxTop:61.9,effectsColor:"#000000"},feat_r_oof_1:{...ge,blackBleed:!1,cardNameY:51.2,cardTypeY:55.45,permanentTextY:64.4,permanentTextColor:"#000000",boxTop:68.9,effectsColor:"#000000"},feat_r_oof_2:{...ge,blackBleed:!1,cardNameY:43.9,cardTypeY:48.1,permanentTextY:57.3,permanentTextColor:"#000000",boxTop:61.9,effectsColor:"#000000"},feat_e_1:{...ge,blackBleed:!1,cardNameY:51.2,cardTypeY:55.45,permanentTextY:64.4,permanentTextColor:"#FFFFFF",boxTop:68.9,effectsColor:"#FFFFFF"},feat_e_2:{...ge,blackBleed:!1,cardNameY:43.9,cardTypeY:48.1,permanentTextY:57.3,permanentTextColor:"#FFFFFF",boxTop:61.9,effectsColor:"#FFFFFF"},spell_c_1:{...re,blackBleed:!0,boxTop:61.2,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},spell_c_2:{...re,blackBleed:!0,boxTop:53.6,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},spell_c_3:{...re,blackBleed:!0,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},spell_c_4:{...re,blackBleed:!0,boxTop:61.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},spell_r_1:{...re,blackBleed:!1,boxTop:61.2,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},spell_r_2:{...re,blackBleed:!1,boxTop:53.6,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},spell_r_3:{...re,blackBleed:!1,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},spell_r_4:{...re,blackBleed:!1,boxTop:61.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},spell_e_1:{...re,blackBleed:!1,boxTop:61.4,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},spell_e_2:{...re,blackBleed:!1,boxTop:53.8,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},spell_e_3:{...re,blackBleed:!1,boxTop:69.1,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},spell_e_4:{...re,blackBleed:!1,boxTop:61.6,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},hero_c_1:{category:"hero",blackBleed:!1,cardNameY:8.75,cardTypeY:13.35,showMainCost:!1,showRecallCost:!1,showBiomes:!1,showHeroStats:!0,effectsX:8,boxTop:68.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},tok_c_1:{...Re,showRecallCost:!1,showBiomes:!0,boxTop:80.2,maxEffectPx:27,compactNarrow:!0},tok_c_2:{...Re,showRecallCost:!1,showBiomes:!0,boxTop:69.2},tok_recall_1:{...Re,showRecallCost:!0,showBiomes:!0,boxTop:80.2,maxEffectPx:27,compactNarrow:!0},tok_recall_2:{...Re,showRecallCost:!0,showBiomes:!0,boxTop:69.2},tok_perm:{...Zr},tok_ne_1:{...Re,showRecallCost:!1,showBiomes:!0,boxTop:80.2,maxEffectPx:27,compactNarrow:!0},tok_ne_2:{...Re,showRecallCost:!1,showBiomes:!0,boxTop:69.2},tok_mana:{...Re,showRecallCost:!1,showBiomes:!1,boxTop:80.2,maxEffectPx:27,compactNarrow:!0},tok_ne_perm:{...Zr}};function an(e,t){if(t==="tok_mana")return"frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_MANA.png";if(e==="NE"){if(t==="tok_ne_perm"||t==="tok_perm")return"frames/OFFICIAL/NE/ALT_NE_FRAME_TOKEN-PERMANENT.png";if(t==="tok_ne_2"||t==="tok_c_2"||t==="tok_recall_2")return"frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_T3.png";if(t.startsWith("tok_"))return"frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_T0.png";e="AX"}let r=e,n=t.slice(-1);return t.startsWith("char_c_")?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_CHARACTER_T${n}.png`:t.startsWith("char_r_")?`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_CHARACTER_T${n}.png`:t.startsWith("char_u_")?`frames/OFFICIAL/${r}/ALT_${r}_U_FRAME_CHARACTER_T${n}.png`:t.startsWith("char_e_")?`frames/OFFICIAL/${r}/ALT_${r}_E_FRAME_EXALTED_CHARACTER_T${n}.png`:t.startsWith("perm_c_")?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_PERMANENT_T${n}.png`:t.startsWith("perm_r_")?`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_PERMANENT_T${n}.png`:t.startsWith("perm_e_")?r==="AX"||r==="OR"?`frames/OFFICIAL/${r}/ALT_${r}_E_FRAME_EXALTED_PERMANENT_T${n}.png`:`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_PERMANENT_T${n}.png`:t.startsWith("expperm_c_")?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_PERMANENT_T${n}.png`:t.startsWith("expperm_r_")?`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_PERMANENT_T${n}.png`:t==="feat_c_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_C_T1.png`:t==="feat_c_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_C_T2.png`:t==="feat_r_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_R_T1.png`:t==="feat_r_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_R_T2.png`:t==="feat_r_oof_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_R_F${r}_T1.png`:t==="feat_r_oof_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_R_F${r}_T2.png`:t==="feat_e_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_E_T1.png`:t==="feat_e_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_E_T2.png`:t.startsWith("spell_c_")?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_SPELL_T${n}.png`:t.startsWith("spell_r_")?`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_SPELL_T${n}.png`:t.startsWith("spell_e_")?`frames/OFFICIAL/${r}/ALT_${r}_E_FRAME_EXALTED_SPELL_T${n}.png`:t==="hero_c_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_HERO.png`:t==="tok_c_1"||t==="tok_ne_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_TOKEN_T0.png`:t==="tok_c_2"||t==="tok_ne_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_TOKEN_T3.png`:t==="tok_recall_1"?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_TOKEN_RECALL_T0.png`:t==="tok_recall_2"?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_TOKEN_RECALL_T3.png`:t==="tok_perm"||t==="tok_ne_perm"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_TOKEN-PERMANENT.png`:`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_CHARACTER_T1.png`}function sn(e){let t=e.filter(a=>a>0),r=Math.max(...e),n=t.length?Math.min(...t):null,o=e.every(a=>a>0);return e.map(a=>a===0?"zero":a===r&&e.filter(i=>i===r).length===1&&t.length>=2?"best":a===n&&t.filter(i=>i===n).length===1&&o?"small":"normal")}var cn={zero:"ZERO",small:"SMALL",normal:"MID",best:"BIG"},Ft=[{key:"forest",file:"FOREST",row:"f"},{key:"mountain",file:"MOUNTAIN",row:"m"},{key:"ocean",file:"OCEAN",row:"o"}];function ln(e,t){let r=e.collectorNumberFormatedId??e.collectorNumberFormatted;if(r){let s=t?.trim().toUpperCase().slice(0,2);return s&&/^(EN|FR|ES|DE|IT)$/.test(s)&&/-(?:EN|FR|ES|DE|IT)$/i.test(r)?r.replace(/-(?:EN|FR|ES|DE|IT)$/i,`-${s}`):r}let n=e.reference??"",o=n.split("_"),a=o.length>=6?o.slice(3).join("-"):n,i=e.set?.code??"";return i?`${i}-${a}`:a}function fn(e,t="en"){let r=q(e.cardType?.name,t),n=(e.cardSubTypes??[]).map(o=>q(o.name,t)).filter(Boolean).join(", ");if(n)return r?`${r} - ${n}`:n;if($e(e)==="HERO"&&r){let o=e.faction?.name?.trim()||Wo[Lt(e)];if(o&&!r.toLowerCase().includes(o.toLowerCase())){let a=t.trim().toLowerCase().slice(0,2);return a==="en"?`${o} ${r}`:a==="de"?`${o}-${r}`:`${r} ${o}`}}return r}function un(e){if(e.artists?.length){let t=e.artists.map(r=>r.name||r.nickName||"").filter(Boolean);if(t.length)return t.join(" - ")}return typeof e.artist=="string"?e.artist:e.artist&&typeof e.artist=="object"?e.artist.name??e.artist.nickName??"":""}function sr(e){return e?typeof e=="string"?{url:e,revoke:!1}:typeof URL<"u"&&typeof URL.createObjectURL=="function"?{url:URL.createObjectURL(e),revoke:!0}:null:null}function dn(e,t,r){let n=0,o=null,a=!1,i=!1,s=()=>{e.onload=null,e.onerror=null},c=u=>{a||i||(a=!0,s(),e.classList.remove("is-loading"),u===null?e.classList.add("is-broken"):e.classList.remove("is-broken"),r?.(u))},l=u=>{if(!(a||i)){if(u!==null&&e.naturalWidth>0&&typeof e.decode=="function"){e.decode().catch(()=>{}).finally(()=>c(u));return}c(u)}},f=()=>{if(i)return;if(n>=t.length){l(null);return}let u=t[n++];if(!u){f();return}o=u,e.src=u,e.complete&&e.naturalWidth>0&&l(o)};return e.onload=()=>l(o),e.onerror=()=>{i||(n<t.length?f():l(null))},f(),()=>{i=!0,s()}}function mn(e,t,r){let n=sr(t.setLogoSource);if(n)return{sources:[n.url],customUrl:n.url,revokeUrl:n.revoke?n.url:void 0};let o=Tt(e.set,{cdnUrl:t.cdnUrl,communityCdnUrl:t.communityCdnUrl}),a=(e.set?.reference??ce(e.reference??"")).toUpperCase(),i=[];return o&&i.push(o),a&&en.has(a)&&i.push(`${r}/logos/${a}.svg`),i.push(`${r}/logos/Altered-Swirl.svg`),{sources:i,customUrl:o}}var Bt=78.2,St=.48;function H(e){return`${(e/U*100).toFixed(3)}cqw`}function pn(e,t=!1){let r=e.length;return t?r>=32?32:r>=24?38:44:r>=34?26:r>=26?30:34}function hn(e,t=!1){let r=e.length;return t&&r<22?31:r>=42?21:r>=36?23:r>=31?25:28}function gn(e){let t=e.length;return t>=105?21:t>=75?23:25}function bn(e){let t=e.length;return t>=60?16:t>=50?18:20}function Mt(e,t,r,n,o=""){let a=Math.max(12,Math.floor(n/100*U/(t*St))),i=Math.max(10,Math.floor(.64*U/(t*St))),s=t*1.2/Y*100,c=t*.22/Y*100,l=r;if(e.forEach((f,u)=>{let d=f.reduce((p,y)=>p+(y.kind==="text"?y.text.length:2),0),x=Math.max(1,d);for(;x>0;){let p=l+s<=Bt?a:i;x-=p,l+=s}u<e.length-1&&(l+=c)}),o){let f=t*.92,u=f*1.18/Y*100,d=Math.max(12,Math.floor(n/100*U/(f*St))),x=Math.max(10,Math.floor(.64*U/(f*St)));e.length>0&&(l+=t*.85/Y*100);let p=o.length;for(;p>0;){let y=l+u<=Bt?d:x;p-=y,l+=u}}return l-r}function xn(e,t,r,n,o,a=""){let i=Math.max(0,n-r),s=Mt(e,t,r,o,a);if(s>=i)return 0;let c=r+(i-s)/2,l=Mt(e,t,c,o,a);return Math.max(0,(i-l)/2)*(Y/U)}function ot(e,t,r){if(r(t))return t;let n=e,o=t-1,a=e;for(;n<=o;){let i=n+o>>1;r(i)?(a=i,n=i+1):o=i-1}return a}function _n(e){let{face:t,effectsEl:r,flavorEl:n,baseEffectPx:o,mainLineCount:a,isFlexEffects:i,echoEl:s,baseEchoPx:c,measure:l}=e,f=l?l.faceWidth():t.clientWidth;if(!f)return;let u=p=>l?l.boxHeight(p):p.clientHeight,d=p=>l?l.scrollHeight(p):p.scrollHeight,x=(p,y)=>l?l.offsetSpan(p,y):Math.max(0,y.offsetTop+y.offsetHeight-p.offsetTop);if(r&&o>0){let p=u(r);if(p>0){let y=o;r.style.fontSize=H(y);let _=Math.max(1,.6/100*f),T=Math.max(2,1.1/100*f);if(i){if(n&&n.classList.add("is-hidden"),y=ot(13,o,L=>(r.style.fontSize=H(L),d(r)<=p+1)),r.style.fontSize=H(y),n&&(a===0||y===o)){n.classList.remove("is-hidden");let S=Array.from(r.querySelectorAll(".ac-card-line"))[0]??n,M=x(S,n);(d(r)>p+1||M>0&&M>p-T)&&(a===0?(y=ot(14,y,v=>(r.style.fontSize=H(v),d(r)<=p+1&&n.offsetHeight<=p-_)),r.style.fontSize=H(y)):n.classList.add("is-hidden"))}}else{let L=r.querySelector(".ac-card-vpad"),S=Array.from(r.querySelectorAll(".ac-card-line"));if(L&&(S.length>0||n)){let M=h=>{let C=S[0]??(h?n:null),m=h&&n?n:S[S.length-1];return!C||!m?0:x(C,m)};n&&n.classList.add("is-hidden"),L.style.height="0px",S.length>0&&(y=ot(13,o,h=>(r.style.fontSize=H(h),M(!1)<=p-_)),r.style.fontSize=H(y));let N=!1;n&&(S.length===0||y===o)&&(n.classList.remove("is-hidden"),S.length===0?(y=ot(14,y,h=>(r.style.fontSize=H(h),M(!0)<=p-_)),r.style.fontSize=H(y),N=!0):M(!0)<=p-T?N=!0:n.classList.add("is-hidden"));let v=h=>{let C=.0015*f;L.style.height="0px";let m=M(h),g=Math.max(0,Math.min(p-m,(p-m)/2+C));for(let E=0;E<5;E++){L.style.height=`${g.toFixed(1)}px`;let w=M(h),B=Math.max(0,Math.min(p-w,(p-w)/2+C));if(Math.abs(B-g)<.8){g=B;break}w>p?g=Math.max(0,g/2):Math.abs(w-m)<1?g=B:g=(g+B)/2,m=w}L.style.height=`${g.toFixed(1)}px`;let b=M(h);return h&&S.length>0&&b>p-_?!1:(g+b>p&&(g=Math.max(0,p-b)),L.style.height=`${(g/f*100).toFixed(3)}cqw`,!0)};!v(N)&&n&&(n.classList.add("is-hidden"),v(!1))}}}}if(s&&c>0){let p=u(s);if(p>0){let y=ot(10,c,_=>(s.style.fontSize=H(_),d(s)<=p+1));s.style.fontSize=H(y)}}}var Pe=function(e,t){let o=e,a=at[t],i=null,s=0,c=null,l=[],f={},u=function(h,C){s=o*4+17,i=(function(m){let g=new Array(m);for(let b=0;b<m;b+=1){g[b]=new Array(m);for(let E=0;E<m;E+=1)g[b][E]=null}return g})(s),d(0,0),d(s-7,0),d(0,s-7),y(),p(),T(h,C),o>=7&&_(h),c==null&&(c=M(o,a,l)),L(c,C)},d=function(h,C){for(let m=-1;m<=7;m+=1)if(!(h+m<=-1||s<=h+m))for(let g=-1;g<=7;g+=1)C+g<=-1||s<=C+g||(0<=m&&m<=6&&(g==0||g==6)||0<=g&&g<=6&&(m==0||m==6)||2<=m&&m<=4&&2<=g&&g<=4?i[h+m][C+g]=!0:i[h+m][C+g]=!1)},x=function(){let h=0,C=0;for(let m=0;m<8;m+=1){u(!0,m);let g=xe.getLostPoint(f);(m==0||h>g)&&(h=g,C=m)}return C},p=function(){for(let h=8;h<s-8;h+=1)i[h][6]==null&&(i[h][6]=h%2==0);for(let h=8;h<s-8;h+=1)i[6][h]==null&&(i[6][h]=h%2==0)},y=function(){let h=xe.getPatternPosition(o);for(let C=0;C<h.length;C+=1)for(let m=0;m<h.length;m+=1){let g=h[C],b=h[m];if(i[g][b]==null)for(let E=-2;E<=2;E+=1)for(let w=-2;w<=2;w+=1)E==-2||E==2||w==-2||w==2||E==0&&w==0?i[g+E][b+w]=!0:i[g+E][b+w]=!1}},_=function(h){let C=xe.getBCHTypeNumber(o);for(let m=0;m<18;m+=1){let g=!h&&(C>>m&1)==1;i[Math.floor(m/3)][m%3+s-8-3]=g}for(let m=0;m<18;m+=1){let g=!h&&(C>>m&1)==1;i[m%3+s-8-3][Math.floor(m/3)]=g}},T=function(h,C){let m=a<<3|C,g=xe.getBCHTypeInfo(m);for(let b=0;b<15;b+=1){let E=!h&&(g>>b&1)==1;b<6?i[b][8]=E:b<8?i[b+1][8]=E:i[s-15+b][8]=E}for(let b=0;b<15;b+=1){let E=!h&&(g>>b&1)==1;b<8?i[8][s-b-1]=E:b<9?i[8][15-b-1+1]=E:i[8][15-b-1]=E}i[s-8][8]=!h},L=function(h,C){let m=-1,g=s-1,b=7,E=0,w=xe.getMaskFunction(C);for(let B=s-1;B>0;B-=2)for(B==6&&(B-=1);;){for(let k=0;k<2;k+=1)if(i[g][B-k]==null){let I=!1;E<h.length&&(I=(h[E]>>>b&1)==1),w(g,B-k)&&(I=!I),i[g][B-k]=I,b-=1,b==-1&&(E+=1,b=7)}if(g+=m,g<0||s<=g){g-=m,m=-m;break}}},S=function(h,C){let m=0,g=0,b=0,E=new Array(C.length),w=new Array(C.length);for(let A=0;A<C.length;A+=1){let $=C[A].dataCount,O=C[A].totalCount-$;g=Math.max(g,$),b=Math.max(b,O),E[A]=new Array($);for(let X=0;X<E[A].length;X+=1)E[A][X]=255&h.getBuffer()[X+m];m+=$;let ue=xe.getErrorCorrectPolynomial(O),de=st(E[A],ue.getLength()-1).mod(ue);w[A]=new Array(ue.getLength()-1);for(let X=0;X<w[A].length;X+=1){let me=X+de.getLength()-w[A].length;w[A][X]=me>=0?de.getAt(me):0}}let B=0;for(let A=0;A<C.length;A+=1)B+=C[A].totalCount;let k=new Array(B),I=0;for(let A=0;A<g;A+=1)for(let $=0;$<C.length;$+=1)A<E[$].length&&(k[I]=E[$][A],I+=1);for(let A=0;A<b;A+=1)for(let $=0;$<C.length;$+=1)A<w[$].length&&(k[I]=w[$][A],I+=1);return k},M=function(h,C,m){let g=Cn.getRSBlocks(h,C),b=yn();for(let w=0;w<m.length;w+=1){let B=m[w];b.put(B.getMode(),4),b.put(B.getLength(),xe.getLengthInBits(B.getMode(),h)),B.write(b)}let E=0;for(let w=0;w<g.length;w+=1)E+=g[w].dataCount;if(b.getLengthInBits()>E*8)throw"code length overflow. ("+b.getLengthInBits()+">"+E*8+")";for(b.getLengthInBits()+4<=E*8&&b.put(0,4);b.getLengthInBits()%8!=0;)b.putBit(!1);for(;!(b.getLengthInBits()>=E*8||(b.put(236,8),b.getLengthInBits()>=E*8));)b.put(17,8);return S(b,g)};f.addData=function(h,C){C=C||"Byte";let m=null;switch(C){case"Numeric":m=Go(h);break;case"Alphanumeric":m=Ko(h);break;case"Byte":m=Xo(h);break;case"Kanji":m=Qo(h);break;default:throw"mode:"+C}l.push(m),c=null},f.isDark=function(h,C){if(h<0||s<=h||C<0||s<=C)throw h+","+C;return i[h][C]},f.getModuleCount=function(){return s},f.make=function(){if(o<1){let h=1;for(;h<40;h++){let C=Cn.getRSBlocks(h,a),m=yn();for(let b=0;b<l.length;b++){let E=l[b];m.put(E.getMode(),4),m.put(E.getLength(),xe.getLengthInBits(E.getMode(),h)),E.write(m)}let g=0;for(let b=0;b<C.length;b++)g+=C[b].dataCount;if(m.getLengthInBits()<=g*8)break}o=h}u(!1,x())},f.createTableTag=function(h,C){h=h||2,C=typeof C>"u"?h*4:C;let m="";m+='<table style="',m+=" border-width: 0px; border-style: none;",m+=" border-collapse: collapse;",m+=" padding: 0px; margin: "+C+"px;",m+='">',m+="<tbody>";for(let g=0;g<f.getModuleCount();g+=1){m+="<tr>";for(let b=0;b<f.getModuleCount();b+=1)m+='<td style="',m+=" border-width: 0px; border-style: none;",m+=" border-collapse: collapse;",m+=" padding: 0px; margin: 0px;",m+=" width: "+h+"px;",m+=" height: "+h+"px;",m+=" background-color: ",m+=f.isDark(g,b)?"#000000":"#ffffff",m+=";",m+='"/>';m+="</tr>"}return m+="</tbody>",m+="</table>",m},f.createSvgTag=function(h,C,m,g){let b={};typeof arguments[0]=="object"&&(b=arguments[0],h=b.cellSize,C=b.margin,m=b.alt,g=b.title),h=h||2,C=typeof C>"u"?h*4:C,m=typeof m=="string"?{text:m}:m||{},m.text=m.text||null,m.id=m.text?m.id||"qrcode-description":null,g=typeof g=="string"?{text:g}:g||{},g.text=g.text||null,g.id=g.text?g.id||"qrcode-title":null;let E=f.getModuleCount()*h+C*2,w,B,k,I,A="",$;for($="l"+h+",0 0,"+h+" -"+h+",0 0,-"+h+"z ",A+='<svg version="1.1" xmlns="http://www.w3.org/2000/svg"',A+=b.scalable?"":' width="'+E+'px" height="'+E+'px"',A+=' viewBox="0 0 '+E+" "+E+'" ',A+=' preserveAspectRatio="xMinYMin meet"',A+=g.text||m.text?' role="img" aria-labelledby="'+N([g.id,m.id].join(" ").trim())+'"':"",A+=">",A+=g.text?'<title id="'+N(g.id)+'">'+N(g.text)+"</title>":"",A+=m.text?'<description id="'+N(m.id)+'">'+N(m.text)+"</description>":"",A+='<rect width="100%" height="100%" fill="white" cx="0" cy="0"/>',A+='<path d="',k=0;k<f.getModuleCount();k+=1)for(I=k*h+C,w=0;w<f.getModuleCount();w+=1)f.isDark(k,w)&&(B=w*h+C,A+="M"+B+","+I+$);return A+='" stroke="transparent" fill="black"/>',A+="</svg>",A},f.createDataURL=function(h,C){h=h||2,C=typeof C>"u"?h*4:C;let m=f.getModuleCount()*h+C*2,g=C,b=m-C;return ta(m,m,function(E,w){if(g<=E&&E<b&&g<=w&&w<b){let B=Math.floor((E-g)/h),k=Math.floor((w-g)/h);return f.isDark(k,B)?0:1}else return 1})},f.createImgTag=function(h,C,m){h=h||2,C=typeof C>"u"?h*4:C;let g=f.getModuleCount()*h+C*2,b="";return b+="<img",b+=' src="',b+=f.createDataURL(h,C),b+='"',b+=' width="',b+=g,b+='"',b+=' height="',b+=g,b+='"',m&&(b+=' alt="',b+=N(m),b+='"'),b+="/>",b};let N=function(h){let C="";for(let m=0;m<h.length;m+=1){let g=h.charAt(m);switch(g){case"<":C+="&lt;";break;case">":C+="&gt;";break;case"&":C+="&amp;";break;case'"':C+="&quot;";break;default:C+=g;break}}return C},v=function(h){h=typeof h>"u"?2:h;let m=f.getModuleCount()*1+h*2,g=h,b=m-h,E,w,B,k,I,A={"\u2588\u2588":"\u2588","\u2588 ":"\u2580"," \u2588":"\u2584","  ":" "},$={"\u2588\u2588":"\u2580","\u2588 ":"\u2580"," \u2588":" ","  ":" "},O="";for(E=0;E<m;E+=2){for(B=Math.floor((E-g)/1),k=Math.floor((E+1-g)/1),w=0;w<m;w+=1)I="\u2588",g<=w&&w<b&&g<=E&&E<b&&f.isDark(B,Math.floor((w-g)/1))&&(I=" "),g<=w&&w<b&&g<=E+1&&E+1<b&&f.isDark(k,Math.floor((w-g)/1))?I+=" ":I+="\u2588",O+=h<1&&E+1>=b?$[I]:A[I];O+=`
`}return m%2&&h>0?O.substring(0,O.length-m-1)+Array(m+1).join("\u2580"):O.substring(0,O.length-1)};return f.createASCII=function(h,C){if(h=h||1,h<2)return v(C);h-=1,C=typeof C>"u"?h*2:C;let m=f.getModuleCount()*h+C*2,g=C,b=m-C,E,w,B,k,I=Array(h+1).join("\u2588\u2588"),A=Array(h+1).join("  "),$="",O="";for(E=0;E<m;E+=1){for(B=Math.floor((E-g)/h),O="",w=0;w<m;w+=1)k=1,g<=w&&w<b&&g<=E&&E<b&&f.isDark(B,Math.floor((w-g)/h))&&(k=0),O+=k?I:A;for(B=0;B<h;B+=1)$+=O+`
`}return $.substring(0,$.length-1)},f.renderTo2dContext=function(h,C){C=C||2;let m=f.getModuleCount();for(let g=0;g<m;g++)for(let b=0;b<m;b++)h.fillStyle=f.isDark(g,b)?"black":"white",h.fillRect(b*C,g*C,C,C)},f};Pe.stringToBytes=function(e){let t=[];for(let r=0;r<e.length;r+=1){let n=e.charCodeAt(r);t.push(n&255)}return t};Pe.createStringToBytes=function(e,t){let r=(function(){let o=Jo(e),a=function(){let c=o.read();if(c==-1)throw"eof";return c},i=0,s={};for(;;){let c=o.read();if(c==-1)break;let l=a(),f=a(),u=a(),d=String.fromCharCode(c<<8|l),x=f<<8|u;s[d]=x,i+=1}if(i!=t)throw i+" != "+t;return s})(),n=63;return function(o){let a=[];for(let i=0;i<o.length;i+=1){let s=o.charCodeAt(i);if(s<128)a.push(s);else{let c=r[o.charAt(i)];typeof c=="number"?(c&255)==c?a.push(c):(a.push(c>>>8),a.push(c&255)):a.push(n)}}return a}};var W={MODE_NUMBER:1,MODE_ALPHA_NUM:2,MODE_8BIT_BYTE:4,MODE_KANJI:8},at={L:1,M:0,Q:3,H:2},be={PATTERN000:0,PATTERN001:1,PATTERN010:2,PATTERN011:3,PATTERN100:4,PATTERN101:5,PATTERN110:6,PATTERN111:7},xe=(function(){let e=[[],[6,18],[6,22],[6,26],[6,30],[6,34],[6,22,38],[6,24,42],[6,26,46],[6,28,50],[6,30,54],[6,32,58],[6,34,62],[6,26,46,66],[6,26,48,70],[6,26,50,74],[6,30,54,78],[6,30,56,82],[6,30,58,86],[6,34,62,90],[6,28,50,72,94],[6,26,50,74,98],[6,30,54,78,102],[6,28,54,80,106],[6,32,58,84,110],[6,30,58,86,114],[6,34,62,90,118],[6,26,50,74,98,122],[6,30,54,78,102,126],[6,26,52,78,104,130],[6,30,56,82,108,134],[6,34,60,86,112,138],[6,30,58,86,114,142],[6,34,62,90,118,146],[6,30,54,78,102,126,150],[6,24,50,76,102,128,154],[6,28,54,80,106,132,158],[6,32,58,84,110,136,162],[6,26,54,82,110,138,166],[6,30,58,86,114,142,170]],t=1335,r=7973,n=21522,o={},a=function(i){let s=0;for(;i!=0;)s+=1,i>>>=1;return s};return o.getBCHTypeInfo=function(i){let s=i<<10;for(;a(s)-a(t)>=0;)s^=t<<a(s)-a(t);return(i<<10|s)^n},o.getBCHTypeNumber=function(i){let s=i<<12;for(;a(s)-a(r)>=0;)s^=r<<a(s)-a(r);return i<<12|s},o.getPatternPosition=function(i){return e[i-1]},o.getMaskFunction=function(i){switch(i){case be.PATTERN000:return function(s,c){return(s+c)%2==0};case be.PATTERN001:return function(s,c){return s%2==0};case be.PATTERN010:return function(s,c){return c%3==0};case be.PATTERN011:return function(s,c){return(s+c)%3==0};case be.PATTERN100:return function(s,c){return(Math.floor(s/2)+Math.floor(c/3))%2==0};case be.PATTERN101:return function(s,c){return s*c%2+s*c%3==0};case be.PATTERN110:return function(s,c){return(s*c%2+s*c%3)%2==0};case be.PATTERN111:return function(s,c){return(s*c%3+(s+c)%2)%2==0};default:throw"bad maskPattern:"+i}},o.getErrorCorrectPolynomial=function(i){let s=st([1],0);for(let c=0;c<i;c+=1)s=s.multiply(st([1,_e.gexp(c)],0));return s},o.getLengthInBits=function(i,s){if(1<=s&&s<10)switch(i){case W.MODE_NUMBER:return 10;case W.MODE_ALPHA_NUM:return 9;case W.MODE_8BIT_BYTE:return 8;case W.MODE_KANJI:return 8;default:throw"mode:"+i}else if(s<27)switch(i){case W.MODE_NUMBER:return 12;case W.MODE_ALPHA_NUM:return 11;case W.MODE_8BIT_BYTE:return 16;case W.MODE_KANJI:return 10;default:throw"mode:"+i}else if(s<41)switch(i){case W.MODE_NUMBER:return 14;case W.MODE_ALPHA_NUM:return 13;case W.MODE_8BIT_BYTE:return 16;case W.MODE_KANJI:return 12;default:throw"mode:"+i}else throw"type:"+s},o.getLostPoint=function(i){let s=i.getModuleCount(),c=0;for(let u=0;u<s;u+=1)for(let d=0;d<s;d+=1){let x=0,p=i.isDark(u,d);for(let y=-1;y<=1;y+=1)if(!(u+y<0||s<=u+y))for(let _=-1;_<=1;_+=1)d+_<0||s<=d+_||y==0&&_==0||p==i.isDark(u+y,d+_)&&(x+=1);x>5&&(c+=3+x-5)}for(let u=0;u<s-1;u+=1)for(let d=0;d<s-1;d+=1){let x=0;i.isDark(u,d)&&(x+=1),i.isDark(u+1,d)&&(x+=1),i.isDark(u,d+1)&&(x+=1),i.isDark(u+1,d+1)&&(x+=1),(x==0||x==4)&&(c+=3)}for(let u=0;u<s;u+=1)for(let d=0;d<s-6;d+=1)i.isDark(u,d)&&!i.isDark(u,d+1)&&i.isDark(u,d+2)&&i.isDark(u,d+3)&&i.isDark(u,d+4)&&!i.isDark(u,d+5)&&i.isDark(u,d+6)&&(c+=40);for(let u=0;u<s;u+=1)for(let d=0;d<s-6;d+=1)i.isDark(d,u)&&!i.isDark(d+1,u)&&i.isDark(d+2,u)&&i.isDark(d+3,u)&&i.isDark(d+4,u)&&!i.isDark(d+5,u)&&i.isDark(d+6,u)&&(c+=40);let l=0;for(let u=0;u<s;u+=1)for(let d=0;d<s;d+=1)i.isDark(d,u)&&(l+=1);let f=Math.abs(100*l/s/s-50)/5;return c+=f*10,c},o})(),_e=(function(){let e=new Array(256),t=new Array(256);for(let n=0;n<8;n+=1)e[n]=1<<n;for(let n=8;n<256;n+=1)e[n]=e[n-4]^e[n-5]^e[n-6]^e[n-8];for(let n=0;n<255;n+=1)t[e[n]]=n;let r={};return r.glog=function(n){if(n<1)throw"glog("+n+")";return t[n]},r.gexp=function(n){for(;n<0;)n+=255;for(;n>=256;)n-=255;return e[n]},r})(),st=function(e,t){if(typeof e.length>"u")throw e.length+"/"+t;let r=(function(){let o=0;for(;o<e.length&&e[o]==0;)o+=1;let a=new Array(e.length-o+t);for(let i=0;i<e.length-o;i+=1)a[i]=e[i+o];return a})(),n={};return n.getAt=function(o){return r[o]},n.getLength=function(){return r.length},n.multiply=function(o){let a=new Array(n.getLength()+o.getLength()-1);for(let i=0;i<n.getLength();i+=1)for(let s=0;s<o.getLength();s+=1)a[i+s]^=_e.gexp(_e.glog(n.getAt(i))+_e.glog(o.getAt(s)));return st(a,0)},n.mod=function(o){if(n.getLength()-o.getLength()<0)return n;let a=_e.glog(n.getAt(0))-_e.glog(o.getAt(0)),i=new Array(n.getLength());for(let s=0;s<n.getLength();s+=1)i[s]=n.getAt(s);for(let s=0;s<o.getLength();s+=1)i[s]^=_e.gexp(_e.glog(o.getAt(s))+a);return st(i,0).mod(o)},n},Cn=(function(){let e=[[1,26,19],[1,26,16],[1,26,13],[1,26,9],[1,44,34],[1,44,28],[1,44,22],[1,44,16],[1,70,55],[1,70,44],[2,35,17],[2,35,13],[1,100,80],[2,50,32],[2,50,24],[4,25,9],[1,134,108],[2,67,43],[2,33,15,2,34,16],[2,33,11,2,34,12],[2,86,68],[4,43,27],[4,43,19],[4,43,15],[2,98,78],[4,49,31],[2,32,14,4,33,15],[4,39,13,1,40,14],[2,121,97],[2,60,38,2,61,39],[4,40,18,2,41,19],[4,40,14,2,41,15],[2,146,116],[3,58,36,2,59,37],[4,36,16,4,37,17],[4,36,12,4,37,13],[2,86,68,2,87,69],[4,69,43,1,70,44],[6,43,19,2,44,20],[6,43,15,2,44,16],[4,101,81],[1,80,50,4,81,51],[4,50,22,4,51,23],[3,36,12,8,37,13],[2,116,92,2,117,93],[6,58,36,2,59,37],[4,46,20,6,47,21],[7,42,14,4,43,15],[4,133,107],[8,59,37,1,60,38],[8,44,20,4,45,21],[12,33,11,4,34,12],[3,145,115,1,146,116],[4,64,40,5,65,41],[11,36,16,5,37,17],[11,36,12,5,37,13],[5,109,87,1,110,88],[5,65,41,5,66,42],[5,54,24,7,55,25],[11,36,12,7,37,13],[5,122,98,1,123,99],[7,73,45,3,74,46],[15,43,19,2,44,20],[3,45,15,13,46,16],[1,135,107,5,136,108],[10,74,46,1,75,47],[1,50,22,15,51,23],[2,42,14,17,43,15],[5,150,120,1,151,121],[9,69,43,4,70,44],[17,50,22,1,51,23],[2,42,14,19,43,15],[3,141,113,4,142,114],[3,70,44,11,71,45],[17,47,21,4,48,22],[9,39,13,16,40,14],[3,135,107,5,136,108],[3,67,41,13,68,42],[15,54,24,5,55,25],[15,43,15,10,44,16],[4,144,116,4,145,117],[17,68,42],[17,50,22,6,51,23],[19,46,16,6,47,17],[2,139,111,7,140,112],[17,74,46],[7,54,24,16,55,25],[34,37,13],[4,151,121,5,152,122],[4,75,47,14,76,48],[11,54,24,14,55,25],[16,45,15,14,46,16],[6,147,117,4,148,118],[6,73,45,14,74,46],[11,54,24,16,55,25],[30,46,16,2,47,17],[8,132,106,4,133,107],[8,75,47,13,76,48],[7,54,24,22,55,25],[22,45,15,13,46,16],[10,142,114,2,143,115],[19,74,46,4,75,47],[28,50,22,6,51,23],[33,46,16,4,47,17],[8,152,122,4,153,123],[22,73,45,3,74,46],[8,53,23,26,54,24],[12,45,15,28,46,16],[3,147,117,10,148,118],[3,73,45,23,74,46],[4,54,24,31,55,25],[11,45,15,31,46,16],[7,146,116,7,147,117],[21,73,45,7,74,46],[1,53,23,37,54,24],[19,45,15,26,46,16],[5,145,115,10,146,116],[19,75,47,10,76,48],[15,54,24,25,55,25],[23,45,15,25,46,16],[13,145,115,3,146,116],[2,74,46,29,75,47],[42,54,24,1,55,25],[23,45,15,28,46,16],[17,145,115],[10,74,46,23,75,47],[10,54,24,35,55,25],[19,45,15,35,46,16],[17,145,115,1,146,116],[14,74,46,21,75,47],[29,54,24,19,55,25],[11,45,15,46,46,16],[13,145,115,6,146,116],[14,74,46,23,75,47],[44,54,24,7,55,25],[59,46,16,1,47,17],[12,151,121,7,152,122],[12,75,47,26,76,48],[39,54,24,14,55,25],[22,45,15,41,46,16],[6,151,121,14,152,122],[6,75,47,34,76,48],[46,54,24,10,55,25],[2,45,15,64,46,16],[17,152,122,4,153,123],[29,74,46,14,75,47],[49,54,24,10,55,25],[24,45,15,46,46,16],[4,152,122,18,153,123],[13,74,46,32,75,47],[48,54,24,14,55,25],[42,45,15,32,46,16],[20,147,117,4,148,118],[40,75,47,7,76,48],[43,54,24,22,55,25],[10,45,15,67,46,16],[19,148,118,6,149,119],[18,75,47,31,76,48],[34,54,24,34,55,25],[20,45,15,61,46,16]],t=function(o,a){let i={};return i.totalCount=o,i.dataCount=a,i},r={},n=function(o,a){switch(a){case at.L:return e[(o-1)*4+0];case at.M:return e[(o-1)*4+1];case at.Q:return e[(o-1)*4+2];case at.H:return e[(o-1)*4+3];default:return}};return r.getRSBlocks=function(o,a){let i=n(o,a);if(typeof i>"u")throw"bad rs block @ typeNumber:"+o+"/errorCorrectionLevel:"+a;let s=i.length/3,c=[];for(let l=0;l<s;l+=1){let f=i[l*3+0],u=i[l*3+1],d=i[l*3+2];for(let x=0;x<f;x+=1)c.push(t(u,d))}return c},r})(),yn=function(){let e=[],t=0,r={};return r.getBuffer=function(){return e},r.getAt=function(n){let o=Math.floor(n/8);return(e[o]>>>7-n%8&1)==1},r.put=function(n,o){for(let a=0;a<o;a+=1)r.putBit((n>>>o-a-1&1)==1)},r.getLengthInBits=function(){return t},r.putBit=function(n){let o=Math.floor(t/8);e.length<=o&&e.push(0),n&&(e[o]|=128>>>t%8),t+=1},r},Go=function(e){let t=W.MODE_NUMBER,r=e,n={};n.getMode=function(){return t},n.getLength=function(i){return r.length},n.write=function(i){let s=r,c=0;for(;c+2<s.length;)i.put(o(s.substring(c,c+3)),10),c+=3;c<s.length&&(s.length-c==1?i.put(o(s.substring(c,c+1)),4):s.length-c==2&&i.put(o(s.substring(c,c+2)),7))};let o=function(i){let s=0;for(let c=0;c<i.length;c+=1)s=s*10+a(i.charAt(c));return s},a=function(i){if("0"<=i&&i<="9")return i.charCodeAt(0)-48;throw"illegal char :"+i};return n},Ko=function(e){let t=W.MODE_ALPHA_NUM,r=e,n={};n.getMode=function(){return t},n.getLength=function(a){return r.length},n.write=function(a){let i=r,s=0;for(;s+1<i.length;)a.put(o(i.charAt(s))*45+o(i.charAt(s+1)),11),s+=2;s<i.length&&a.put(o(i.charAt(s)),6)};let o=function(a){if("0"<=a&&a<="9")return a.charCodeAt(0)-48;if("A"<=a&&a<="Z")return a.charCodeAt(0)-65+10;switch(a){case" ":return 36;case"$":return 37;case"%":return 38;case"*":return 39;case"+":return 40;case"-":return 41;case".":return 42;case"/":return 43;case":":return 44;default:throw"illegal char :"+a}};return n},Xo=function(e){let t=W.MODE_8BIT_BYTE,r=e,n=Pe.stringToBytes(e),o={};return o.getMode=function(){return t},o.getLength=function(a){return n.length},o.write=function(a){for(let i=0;i<n.length;i+=1)a.put(n[i],8)},o},Qo=function(e){let t=W.MODE_KANJI,r=e,n=Pe.stringToBytes;(function(i,s){let c=n(i);if(c.length!=2||(c[0]<<8|c[1])!=s)throw"sjis not supported."})("\u53CB",38726);let o=n(e),a={};return a.getMode=function(){return t},a.getLength=function(i){return~~(o.length/2)},a.write=function(i){let s=o,c=0;for(;c+1<s.length;){let l=(255&s[c])<<8|255&s[c+1];if(33088<=l&&l<=40956)l-=33088;else if(57408<=l&&l<=60351)l-=49472;else throw"illegal char at "+(c+1)+"/"+l;l=(l>>>8&255)*192+(l&255),i.put(l,13),c+=2}if(c<s.length)throw"illegal char at "+(c+1)},a},En=function(){let e=[],t={};return t.writeByte=function(r){e.push(r&255)},t.writeShort=function(r){t.writeByte(r),t.writeByte(r>>>8)},t.writeBytes=function(r,n,o){n=n||0,o=o||r.length;for(let a=0;a<o;a+=1)t.writeByte(r[a+n])},t.writeString=function(r){for(let n=0;n<r.length;n+=1)t.writeByte(r.charCodeAt(n))},t.toByteArray=function(){return e},t.toString=function(){let r="";r+="[";for(let n=0;n<e.length;n+=1)n>0&&(r+=","),r+=e[n];return r+="]",r},t},Zo=function(){let e=0,t=0,r=0,n="",o={},a=function(s){n+=String.fromCharCode(i(s&63))},i=function(s){if(s<0)throw"n:"+s;if(s<26)return 65+s;if(s<52)return 97+(s-26);if(s<62)return 48+(s-52);if(s==62)return 43;if(s==63)return 47;throw"n:"+s};return o.writeByte=function(s){for(e=e<<8|s&255,t+=8,r+=1;t>=6;)a(e>>>t-6),t-=6},o.flush=function(){if(t>0&&(a(e<<6-t),e=0,t=0),r%3!=0){let s=3-r%3;for(let c=0;c<s;c+=1)n+="="}},o.toString=function(){return n},o},Jo=function(e){let t=e,r=0,n=0,o=0,a={};a.read=function(){for(;o<8;){if(r>=t.length){if(o==0)return-1;throw"unexpected end of file./"+o}let c=t.charAt(r);if(r+=1,c=="=")return o=0,-1;if(c.match(/^\s$/))continue;n=n<<6|i(c.charCodeAt(0)),o+=6}let s=n>>>o-8&255;return o-=8,s};let i=function(s){if(65<=s&&s<=90)return s-65;if(97<=s&&s<=122)return s-97+26;if(48<=s&&s<=57)return s-48+52;if(s==43)return 62;if(s==47)return 63;throw"c:"+s};return a},ea=function(e,t){let r=e,n=t,o=new Array(e*t),a={};a.setPixel=function(l,f,u){o[f*r+l]=u},a.write=function(l){l.writeString("GIF87a"),l.writeShort(r),l.writeShort(n),l.writeByte(128),l.writeByte(0),l.writeByte(0),l.writeByte(0),l.writeByte(0),l.writeByte(0),l.writeByte(255),l.writeByte(255),l.writeByte(255),l.writeString(","),l.writeShort(0),l.writeShort(0),l.writeShort(r),l.writeShort(n),l.writeByte(0);let f=2,u=s(f);l.writeByte(f);let d=0;for(;u.length-d>255;)l.writeByte(255),l.writeBytes(u,d,255),d+=255;l.writeByte(u.length-d),l.writeBytes(u,d,u.length-d),l.writeByte(0),l.writeString(";")};let i=function(l){let f=l,u=0,d=0,x={};return x.write=function(p,y){if(p>>>y)throw"length over";for(;u+y>=8;)f.writeByte(255&(p<<u|d)),y-=8-u,p>>>=8-u,d=0,u=0;d=p<<u|d,u=u+y},x.flush=function(){u>0&&f.writeByte(d)},x},s=function(l){let f=1<<l,u=(1<<l)+1,d=l+1,x=c();for(let L=0;L<f;L+=1)x.add(String.fromCharCode(L));x.add(String.fromCharCode(f)),x.add(String.fromCharCode(u));let p=En(),y=i(p);y.write(f,d);let _=0,T=String.fromCharCode(o[_]);for(_+=1;_<o.length;){let L=String.fromCharCode(o[_]);_+=1,x.contains(T+L)?T=T+L:(y.write(x.indexOf(T),d),x.size()<4095&&(x.size()==1<<d&&(d+=1),x.add(T+L)),T=L)}return y.write(x.indexOf(T),d),y.write(u,d),y.flush(),p.toByteArray()},c=function(){let l={},f=0,u={};return u.add=function(d){if(u.contains(d))throw"dup key:"+d;l[d]=f,f+=1},u.size=function(){return f},u.indexOf=function(d){return l[d]},u.contains=function(d){return typeof l[d]<"u"},u};return a},ta=function(e,t,r){let n=ea(e,t);for(let s=0;s<t;s+=1)for(let c=0;c<e;c+=1)n.setPixel(c,s,r(c,s));let o=En();n.write(o);let a=Zo(),i=o.toByteArray();for(let s=0;s<i.length;s+=1)a.writeByte(i[s]);return a.flush(),"data:image/gif;base64,"+a},Rn=Pe,ks=Pe.stringToBytes;var ra=[14,26,42,62,84,106,122,152,180,213],na=500,oa=new TextEncoder,aa={size:0,path:""};function sa(e){let t=oa.encode(e).length,r=ra.findIndex(n=>t+3<=n);return r===-1?10:r+1}var wn=new Me(na);function Tn(e){let t=wn.get(e);if(t)return t;let r;try{r=Rn(sa(e),"M"),r.addData(e),r.make()}catch{return aa}let n=r.getModuleCount(),o="";for(let i=0;i<n;i++){let s=0;for(;s<n;){if(!r.isDark(i,s)){s++;continue}let c=s;for(;s<n&&r.isDark(i,s);)s++;o+=`M${c} ${i}h${s-c}v1H${c}z`}}let a={size:n,path:o};return wn.set(e,a),a}var kt="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";function ia(e=10){let t=Math.max(0,e|0);if(t===0)return"";let r="";if(typeof crypto<"u"&&typeof crypto.getRandomValues=="function"){let n=new Uint32Array(t);crypto.getRandomValues(n);for(let o=0;o<t;o++)r+=kt[n[o]%kt.length]}else for(let n=0;n<t;n++)r+=kt[Math.floor(Math.random()*kt.length)];return r}function $t(e,t,r=!1){return!r||t.toUpperCase()==="UNIQUE"?e:`${e}-${ia(10)}`}var ca=.35,la=/^#.+#$/,Bn=/\[\[.*?\]\]|\[.*?\]|\{[A-Za-z0-9]\}|[^\s\[\]\{\}.,;:!?—•()]+|[.,;:!?—•()]+|\s+/g,ir=/^\s*(\{[A-Za-z]\}|•|\[{1,2}(?:Completed|Accomplie|Completada|Vollbracht|Eseguita)\]{1,2})/i,An=/^[.,;:!?—]+$/,fa=/^[.!?]+$/;function it(e){return typeof e=="string"&&la.test(e.trim())}function It(e){return e==null?"":String(e).trim().replace(/^#(.+)#$/,"$1")}function le(e,t){if(e!=null&&e!==""){let r=Number(It(e));if(Number.isFinite(r))return Math.round(r)}return t!=null&&Number.isFinite(Number(t))?Math.round(Number(t)):null}function Mn(e,t){if(we(e)!=="RARE")return{mainCost:!1,recallCost:!1,forest:!1,mountain:!1,ocean:!1};let r=(o,a,i,s=!1)=>o?!0:!t||a===null?!1:a!==(i===null&&s?0:i),n=(e.cardType?.reference??"").trim().toUpperCase()==="CHARACTER";return{mainCost:r(it(e.displayCosts?.main),le(e.displayCosts?.main,e.mainCost),t?le(t.displayCosts?.main,t.mainCost):null),recallCost:r(it(e.displayCosts?.recall),le(e.displayCosts?.recall,e.recallCost),t?le(t.displayCosts?.recall,t.recallCost):null),forest:r(it(e.displayPowers?.forest),le(e.displayPowers?.forest,e.forestPower),t?le(t.displayPowers?.forest,t.forestPower):null,n),mountain:r(it(e.displayPowers?.mountain),le(e.displayPowers?.mountain,e.mountainPower),t?le(t.displayPowers?.mountain,t.mountainPower):null,n),ocean:r(it(e.displayPowers?.ocean),le(e.displayPowers?.ocean,e.oceanPower),t?le(t.displayPowers?.ocean,t.oceanPower):null,n)}}function Ln(e){return e?.trim()?Je(e).map(t=>t.trim()).filter(t=>t.length>0):[]}function cr(e){return e.trim()?kn(e).filter(t=>!t.isReminder).map(t=>t.text).join("").trim():""}function kn(e){let t=nr(e);if(t.size===0)return e?[{isReminder:!1,text:e}]:[];let r=[],n=0;for(let[o,a]of[...t.entries()].sort((i,s)=>i[0]-s[0]))o<n||(o>n&&r.push({isReminder:!1,text:e.slice(n,o)}),r.push({isReminder:!0,text:e.slice(o,a+1)}),n=a+1);return n<e.length&&r.push({isReminder:!1,text:e.slice(n)}),r}function $n(e){return/^\s+$/.test(e)}function In(e){return e.replace(/\u00a0/g," ").replace(/’/g,"'").toLowerCase()}function Fn(e){return e.trim().replace(/^\[+|\]+$/g,"").toUpperCase()}function lr(e){if(!e.trim())return[];let t=[];for(let r of e.matchAll(Bn))$n(r[0])||t.push(In(r[0]));return t}function ua(e,t){let r=new Array(t.length+1).fill(0);for(let n=0;n<e.length;n++){let o=0;for(let a=0;a<t.length;a++){let i=r[a+1];r[a+1]=e[n]===t[a]?o+1:Math.max(r[a+1],r[a]),o=i}}return r[t.length]}function Sn(e){let t=0;for(;t<e.length&&/\s/.test(e[t]);)t++;let r=e.length;for(;r>t&&/\s/.test(e[r-1]);)r--;return t>=r?e:`${e.slice(0,t)}#${e.slice(t,r)}#${e.slice(r)}`}function da(e,t){if(!t.trim()||t.includes("#"))return t;let r=kn(t);if(e===null)return r.map(_=>_.isReminder?_.text:Sn(_.text)).join("");let n=lr(cr(e)),o=[];for(let _=0;_<r.length;_++)if(!r[_].isReminder)for(let T of r[_].text.matchAll(Bn))o.push({segIndex:_,text:T[0],isSpace:$n(T[0])});let a=[];for(let _=0;_<o.length;_++)o[_].isSpace||a.push(_);if(a.length===0)return t;if(n.length===0)return r.map(_=>_.isReminder?_.text:Sn(_.text)).join("");let i=n.length,s=a.length,c=a.map(_=>In(o[_].text)),l=Array.from({length:i+1},()=>new Array(s+1).fill(0));for(let _=i-1;_>=0;_--)for(let T=s-1;T>=0;T--)l[_][T]=n[_]===c[T]?l[_+1][T+1]+1:Math.max(l[_+1][T],l[_][T+1]);let f=new Array(o.length).fill(!1),u=0,d=0;for(;u<i&&d<s;)n[u]===c[d]?(f[a[d]]=!0,u++,d++):l[u+1][d]>=l[u][d+1]?u++:d++;let x=new Array(o.length).fill(!1);for(let _ of a)x[_]=!f[_];for(let _=1;_<a.length-1;_++){let T=a[_],L=a[_-1],S=a[_+1];if(!x[T]&&x[L]&&x[S]&&o[T].segIndex===o[L].segIndex&&o[T].segIndex===o[S].segIndex){let M=o[T].text;(M.length<=3||An.test(M))&&(x[T]=!0)}}if(a.length>1){let _=a[a.length-1],T=a[a.length-2];if(!x[_]&&x[T]&&o[_].segIndex===o[T].segIndex&&fa.test(o[_].text)){let L=-1,S=!0;for(let M=0;M<a.length-1;M++)if(!x[a[M]]){if(M===0&&ir.test(o[a[M]].text)){L=M;continue}if(M===1&&L===0&&An.test(o[a[M]].text))continue;S=!1;break}S&&(x[_]=!0)}}for(let _=1;_<o.length-1;_++)o[_].isSpace&&x[_-1]&&x[_+1]&&o[_].segIndex===o[_-1].segIndex&&o[_].segIndex===o[_+1].segIndex&&(x[_]=!0);let p=[],y=0;for(let _=0;_<r.length;_++){if(r[_].isReminder){p.push(r[_].text);continue}let T=!1;for(;y<o.length&&o[y].segIndex===_;)x[y]&&!T?(p.push("#"),T=!0):!x[y]&&T&&(p.push("#"),T=!1),p.push(o[y].text),y++;T&&p.push("#")}return p.join("")}function fr(e,t){if(!t?.trim())return t??"";if(t.includes("#"))return t;let r=Ln(e),n=Ln(t);if(n.length===0)return t;let o=r.map(cr),a=n.map(cr),i=o.map(lr),s=a.map(lr),c=new Set,l=new Map;for(let u=0;u<s.length;u++)for(let d=0;d<i.length;d++)if(!c.has(d)&&s[u].length===i[d].length&&s[u].every((x,p)=>x===i[d][p])){l.set(u,d),c.add(d);break}let f=[];for(let u=0;u<s.length;u++)if(!l.has(u))for(let d=0;d<i.length;d++){if(c.has(d))continue;let x=i[d].length+s[u].length;if(x===0)continue;let p=2*ua(i[d],s[u])/x;p>=ca&&f.push({ratio:p,ri:u,ci:d})}f.sort((u,d)=>d.ratio-u.ratio||u.ri-d.ri||u.ci-d.ci);for(let{ri:u,ci:d}of f)!l.has(u)&&!c.has(d)&&(l.set(u,d),c.add(d));for(let u=0;u<a.length;u++){if(l.has(u))continue;let d=ir.exec(a[u]);if(!d)continue;let x=Fn(d[1]);for(let p=0;p<o.length;p++){if(c.has(p))continue;let y=ir.exec(o[p]);if(y&&Fn(y[1])===x){l.set(u,p),c.add(p);break}}}return n.map((u,d)=>{let x=l.get(d);return da(x!==void 0?r[x]:null,u)}).join(`
`)}var Pn="ac-card-renderer-styles",ma="ac-card-renderer-fonts:",Ce="ac-cr-adobe-rgb",pa="ac-cr-adobe-rgb-defs";function Pt(e,t=Ce){let r=e.createElementNS(Qe,"svg");r.setAttribute("class","ac-card-color-filter"),r.setAttribute("width","0"),r.setAttribute("height","0"),r.setAttribute("aria-hidden","true");let n=e.createElementNS(Qe,"defs"),o=e.createElementNS(Qe,"filter");o.setAttribute("id",t),o.setAttribute("color-interpolation-filters","linearRGB");let a=e.createElementNS(Qe,"feColorMatrix");return a.setAttribute("type","matrix"),a.setAttribute("values",Dr),o.appendChild(a),n.appendChild(o),r.appendChild(n),r}function Nn(e){if(!e.getElementById(Ce)&&e.body){let t=Pt(e,Ce);t.id=pa,e.body.appendChild(t)}return Ce}function ve(e){let t=Ee(e,K);return Ze.map(r=>{let n=[`url('${t}/fonts/${r.woff2}') format('${r.format}')`];return r.ttf&&n.push(`url('${t}/fonts/${r.ttf}') format('truetype')`),`@font-face {
  font-family: '${r.family}';
  src: ${n.join(`,
       `)};
  font-weight: ${r.weight};
  font-style: ${r.style};
  font-display: swap;
}`}).join(`
`)}var Ne=`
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

.ac-card-effects .ac-card-line,
.ac-card-echo .ac-card-line {
  display: block;
  margin: 0 0 0.22em;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}

.ac-card-echo .ac-card-line {
  margin-bottom: 0.18em;
}

.ac-card-effects .ac-card-line.is-bullet,
.ac-card-echo .ac-card-line.is-bullet {
  padding-left: 0.72em;
  text-indent: -0.72em;
}

.ac-card-effects .ac-card-line:last-child,
.ac-card-echo .ac-card-line:last-child {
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

.ac-card-effects .b,
.ac-card-echo .b {
  font-weight: 800;
}

.ac-card-effects .i,
.ac-card-echo .i {
  font-style: italic;
}

.ac-card-effects .u,
.ac-card-echo .u {
  text-decoration: underline;
  text-underline-offset: 0.1em;
}

.ac-card-effects .rem,
.ac-card-echo .rem {
  font-size: 0.87em;
  color: #544d46;
}

.ac-card-effects.is-dark-box .rem,
.ac-card-echo .rem {
  color: rgba(255, 255, 255, 0.72);
}

.ac-card-effects .gold,
.ac-card-echo .gold {
  color: #8c6314;
}

.ac-card-effects.is-dark-box .gold,
.ac-card-echo .gold {
  color: #f9cf5e;
}

.ac-card-effects .glyph,
.ac-card-echo .glyph {
  display: inline-block;
  vertical-align: -0.09em;
  margin: 0 0.04em 0 0.01em;
  font-family: 'alteredicons', sans-serif;
  font-style: normal;
  font-weight: 400;
  line-height: 1;
}

.ac-card-effects .num,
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

.ac-card-effects .num.rem,
.ac-card-echo .num.rem {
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
`;function ct(e,t){let r=e??(typeof document<"u"?document:void 0);if(!r?.head)return;let n=r.getElementById(Pn);if(n)n.textContent!==Ne&&(n.textContent=Ne);else{let i=r.createElement("style");i.id=Pn,i.textContent=Ne,r.head.appendChild(i)}let o=Ee(J(t,K),K);if(!r.head.querySelector(`style[data-ac-fonts-base="${o}"]`)){let i=ve(t),s=r.createElement("style");s.id=`${ma}${o}`,s.setAttribute("data-ac-fonts-base",o),s.textContent=i,r.head.appendChild(s)}}async function Nt(e,t){let r=t??(typeof document<"u"?document:void 0);ct(r,e),!(!r||!("fonts"in r)||typeof r.fonts?.load!="function")&&await Promise.allSettled(Ze.map(n=>r.fonts.load(n.loadSpec)))}function vt(e){let t=Number.isFinite(e?.zoom)?Math.min(300,Math.max(100,Number(e.zoom))):ae.zoom,r=Number.isFinite(e?.x)?Math.min(100,Math.max(0,Number(e.x))):ae.x,n=Number.isFinite(e?.y)?Math.min(100,Math.max(0,Number(e.y))):ae.y,o=!!e?.flipX;return{zoom:t,x:r,y:n,flipX:o}}function ur(e,t){let{size:r,path:n}=Tn(e),o=t?.label??e;return`<svg viewBox="0 0 ${r} ${r}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" aria-label="${te(o)}"><rect width="${r}" height="${r}" fill="#ffffff"/><path d="${n}" fill="#000000"/></svg>`}function vn(e,t){let r=It(e);return r!==""?r:t!=null?String(t):""}function ha(e,t){let r=e.displayPowers?.[t];if(r!=null&&r!==""){let o=Number(It(r));if(Number.isFinite(o))return Math.max(0,Math.round(o))}let n=t==="forest"?e.forestPower:t==="mountain"?e.mountainPower:e.oceanPower;return Number.isFinite(n)?Math.max(0,Math.round(Number(n))):0}var On={en:{forest:"Forest",mountain:"Mountain",ocean:"Ocean"},fr:{forest:"For\xEAt",mountain:"Montagne",ocean:"Oc\xE9an"},es:{forest:"Bosque",mountain:"Monta\xF1a",ocean:"Oc\xE9ano"},de:{forest:"Wald",mountain:"Gebirge",ocean:"Ozean"},it:{forest:"Foresta",mountain:"Montagna",ocean:"Oceano"}},Dn={en:{main:"Hand cost",recall:"Reserve cost"},fr:{main:"Co\xFBt de main",recall:"Co\xFBt de r\xE9serve"},es:{main:"Coste de mano",recall:"Coste de reserva"},de:{main:"Handkosten",recall:"Reservekosten"},it:{main:"Costo di mano",recall:"Costo di riserva"}};function ga(e){let t=(e.cardType?.reference??"").trim().toUpperCase();return t==="TOKEN_MANA"?!1:e.forestPower!=null||e.mountainPower!=null||e.oceanPower!=null||e.displayPowers?.forest!=null||e.displayPowers?.mountain!=null||e.displayPowers?.ocean!=null?!0:t==="TOKEN"?!1:e.mainCost!=null||e.recallCost!=null}var Un={AX:{bg:"#f9efe5",icon:"#9b7969"},BR:{bg:"#fdeded",icon:"#a8736b"},LY:{bg:"#f2e9ec",icon:"#ba7c88"},MU:{bg:"#ebf4eb",icon:"#7f937c"},OR:{bg:"#d4dfeb",icon:"#698196"},YZ:{bg:"#f2eaf5",icon:"#877a9d"}};function ba(e,t){return`<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><circle cx="32" cy="32" r="27" fill="${e}"/><g transform="rotate(-45 32 32)"><path d="M27.5 12.5 A11.5 11.5 0 0 0 26.5 31.5 L26.5 47.5 A5.5 5.5 0 0 0 37.5 47.5 L37.5 31.5 A11.5 11.5 0 0 0 36.5 12.5 L36.5 21.5 A4.5 4.5 0 0 1 27.5 21.5 Z" fill="${t}"/><circle cx="32" cy="47.5" r="2.2" fill="${e}"/></g></svg>`}function Te(e,t={},r){let n=r??document,o=J(t.assetsBaseUrl,K);ct(n,o);let a=ie(t.locale??e.forge?.lang),i=Lt(e),s=we(e),c=Mn(e,t.commonCard),l=Ie(e,a),f=nt[l],u=rt(l),d=vt(t.bgTransform??e.artConfig??e.forge?.bgTransform),x=(e.set?.reference??ce(e.reference??"")).toUpperCase(),p=n.createElement("span");p.className="ac-card-face",f.blackBleed&&p.classList.add("is-black-bleed"),f.category==="hero"&&p.classList.add("is-hero"),(f.category==="landpermanent"||f.category==="exppermanent"||f.category==="feat"||l==="tok_perm"||l==="tok_ne_perm")&&p.classList.add("is-permanent"),p.dataset.reference=e.reference??"",p.dataset.frameType=l,p.dataset.locale=a;let y=[],_=[],T=[],L=!1,S=(R,F,D)=>{T.push(new Promise(P=>{let Z=dn(R,F,j=>{L||D?.(j),P()});_.push(()=>{Z(),P()})}))},M=n.createElement("span");M.className="ac-card-art-stage";let N=n.createElement("span");N.className="ac-card-art-pan";let v=n.createElement("img");v.className="ac-card-art-img is-loading",v.alt=q(e.name,a),v.crossOrigin="anonymous",v.decoding="async",t.eager&&v.setAttribute("fetchpriority","high");let h=d,C=!1,m=R=>{N.style.transformOrigin=`${R.x}% ${R.y}%`,N.style.transform=`scale(${R.zoom/100})`,v.style.objectPosition=`${R.flipX?100-R.x:R.x}% ${R.y}%`,v.style.transform=R.flipX?"scaleX(-1)":"none"},g=R=>{h=vt(R),m(C?ae:h)};g(d);let b=`${o}/img/ALT_OFFICIAL_CARDBACK.png`,E=sr(t.illustrationSource),w;E?(E.revoke&&y.push(E.url),w=E.url===b?[E.url]:[E.url,b]):(w=wt(e,u,{cdnUrl:t.cdnUrl,communityCdnUrl:t.communityCdnUrl,locale:a}),w.includes(b)||w.push(b));let B=R=>{if(R){let F=Nn(n);v.style.filter=`url(#${F})`,p.dataset.artColorFix="adobe-rgb"}else v.style.filter="",delete p.dataset.artColorFix};S(v,w,R=>{if(L)return;let F=R===null||R===b;C=F,p.dataset.artStatus=F?"fallback":"loaded",p.classList.toggle("is-art-fallback",F),B(!F&&Ke(R)),m(F?ae:h),t.onArtStatus?.(F?"fallback":"loaded")}),N.appendChild(v),M.appendChild(N),p.appendChild(M);let k=f.showBiomes&&ga(e),I=k?Ft.map(R=>ha(e,R.key)):[];if(k){let R=sn(I),F=n.createElement("span");F.className="ac-card-biome-badges",Ft.forEach((D,P)=>{let Z=R[P],j=n.createElement("img");j.className=`ac-card-biome-badge ac-card-biome-badge--${D.row}`,j.alt="",j.crossOrigin="anonymous",S(j,[`${o}/biomes/ALT_COMPONENT_${D.file}_${cn[Z]}.svg`]),F.appendChild(j)}),p.appendChild(F)}let A=n.createElement("img");A.className="ac-card-frame-img",A.alt="",A.crossOrigin="anonymous",A.decoding="sync",S(A,[`${o}/${an(i,l)}`]),p.appendChild(A);let $=Dn[a]??Dn.en,O=vn(e.displayCosts?.main,e.mainCost);if(f.showMainCost&&O!==""){let R=n.createElement("span"),F=["ac-card-cost","ac-card-cost--main"];O.length>=2&&F.push("is-double-digit"),c.mainCost&&F.push("is-rare-diff"),R.className=F.join(" "),R.setAttribute("aria-label",`${$.main} ${O}`),R.textContent=O,p.appendChild(R)}let ue=vn(e.displayCosts?.recall,e.recallCost);if(f.showRecallCost&&ue!==""){let R=n.createElement("span"),F=["ac-card-cost","ac-card-cost--recall"];ue.length>=2&&F.push("is-double-digit"),c.recallCost&&F.push("is-rare-diff"),R.className=F.join(" "),R.setAttribute("aria-label",`${$.recall} ${ue}`),R.textContent=ue,p.appendChild(R)}let zt=q(e.name,a),de=n.createElement("span");de.className="ac-card-title",de.style.top=`${f.cardNameY}%`,de.style.fontSize=H(pn(zt,f.category==="hero")),de.textContent=zt,p.appendChild(de);let X=fn(e,a);if(X){let R=n.createElement("span");R.className="ac-card-type",R.style.top=`${f.cardTypeY}%`,R.style.fontSize=H(hn(X,f.category==="hero")),R.textContent=X,p.appendChild(R)}if(k){let R=On[a]??On.en,F=n.createElement("span");F.className="ac-card-biomes",F.setAttribute("role","list"),Ft.forEach((D,P)=>{let Z=n.createElement("span"),j=String(I[P]),fe=["ac-card-biome-row",`ac-card-biome-row--${D.row}`];j.length>=2&&fe.push("is-double-digit"),c[D.key]&&fe.push("is-rare-diff"),Z.className=fe.join(" "),Z.setAttribute("role","listitem"),Z.setAttribute("aria-label",`${R[D.key]} ${j}`),Z.textContent=j,F.appendChild(Z)}),p.appendChild(F)}if(f.showHeroStats){let R=n.createElement("span");R.className="ac-card-hero-stats";let F=e.reserve,D=typeof F=="number"&&Number.isFinite(F)&&F>0?Math.min(8,Math.round(F)):2,P=e.permanent,Z=Jr.test(e.reference??"")?3:2,j=typeof P=="number"&&Number.isFinite(P)&&P>0?Math.min(8,Math.round(P)):Z,fe=rn(a),Se=n.createElement("span");Se.className="ac-card-hero-slot-group ac-card-hero-slot-group--reserve",Se.innerHTML=`<span class="ac-card-hero-slot-label">${te(fe.reserve)}</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(D)}</span>`;let Be=n.createElement("span");Be.className="ac-card-hero-slot-group ac-card-hero-slot-group--landmarks",Be.innerHTML=`<span class="ac-card-hero-slot-label">${te(fe.landmarks)}</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(j)}</span>`,R.appendChild(Se),R.appendChild(Be),p.appendChild(R)}if(f.permanentTextY!=null&&f.permanentReminderKind){if(f.permanentReminderKind==="expedition"){let D=Un[i]??Un.AX,P=n.createElement("span");P.className="ac-card-perm-badge",P.setAttribute("aria-hidden","true"),P.style.top=`${f.permanentTextY}%`,P.style.backgroundColor=D.bg,P.innerHTML=ba(D.icon,D.bg),p.appendChild(P)}let R=tn(f.permanentReminderKind,a),F=n.createElement("span");F.className="ac-card-perm-reminder",F.style.top=`${f.permanentTextY}%`,F.style.color=f.permanentTextColor??"#000000",F.style.fontSize=H(gn(R)),F.textContent=R,p.appendChild(F)}let me=q(e.mainEffect,a),je=tt(e.echoEffect,a),Wt=t.commonCard?q(t.commonCard.mainEffect,a):"",Vt=t.commonCard?tt(t.commonCard.echoEffect,a):"";if(f.category==="feat"){if(!je.trim()){let R=et(me);R.completed&&(me=R.main,je=R.completed)}if(t.commonCard&&!Vt.trim()){let R=et(Wt);R.completed&&(Wt=R.main,Vt=R.completed)}}s==="RARE"&&t.commonCard&&(me=fr(Wt,me),je=fr(Vt,je));let Lr=ke(me),Ae=ke(je),oe=!f.hasEchoBox&&Ae.length>0?[...Lr,...Ae]:Lr,ut=q(e.flavorText,a).trim(),jt=ut.length>0&&f.category!=="hero"&&f.category!=="token",Q=null,Fr=null,Ge=0,dt=!1;if(oe.length>0||jt){let R=or(oe);Ge=oe.length>0?Wr(R,oe.length,f.maxEffectPx??31,!!f.compactNarrow):Math.min(f.maxEffectPx??31,28);let F=f.effectsX===7?86:85,D=f.effectsX===7?65.5:64.5,P=f.compactNarrow&&!f.hasEchoBox?D:F;dt=f.hasEchoBox||!!f.compactNarrow,Q=n.createElement("span");let Z=f.effectsColor.trim().toUpperCase()==="#FFFFFF";Q.className=["ac-card-effects",dt&&"is-flex",Z&&"is-dark-box"].filter(Boolean).join(" "),Q.style.left=`${f.effectsX}%`,Q.style.width=`${P}%`,Q.style.top=`${f.boxTop}%`,Q.style.bottom=`${(100-f.boxBottom).toFixed(2)}%`,Q.style.color=f.effectsColor,Q.style.fontSize=H(Ge);let j=Math.max(0,f.boxBottom-f.boxTop),fe=jt&&(oe.length===0||Mt(oe,Ge,f.boxTop,P,ut)<=j-1.5),Se=jt?`<span class="ac-card-flavor${fe?"":" is-hidden"}">${oe.length>0?'<span class="ac-card-flavor-rule" aria-hidden="true"></span>':""}<span class="ac-card-flavor-text">${te(ut)}</span></span>`:"";if(dt)Q.innerHTML=At(oe)+Se;else{let Be=Math.max(0,Bt-f.boxTop)*(Y/U),Eo=Be>0?`${Be.toFixed(2)}cqw`:"0",Ro=xn(oe,Ge,f.boxTop,f.boxBottom,F,fe?ut:""),wo=`<span class="ac-card-qr-spacer-top" style="height:${Eo}"></span><span class="ac-card-qr-spacer"></span><span class="ac-card-vpad" style="height:${Ro.toFixed(3)}cqw"></span>`;Q.innerHTML=wo+At(oe)+Se}Fr=Q.querySelector(".ac-card-flavor"),p.appendChild(Q)}let Le=null,Gt=0;f.hasEchoBox&&Ae.length>0&&(Gt=Vr(or(Ae),Ae.length),Le=n.createElement("span"),Le.className="ac-card-echo",Le.style.fontSize=H(Gt),Le.innerHTML=`<span class="ac-card-echo-inner">${At(Ae)}</span>`,p.appendChild(Le));let _o=$t(e.reference??"",s,t.qrNonce??!1),Kt=n.createElement("span");Kt.className="ac-card-qr",Kt.innerHTML=ur(_o),p.appendChild(Kt);let mt=n.createElement("span");mt.className="ac-card-qr-logo",mt.setAttribute("aria-hidden","true");let pt=n.createElement("img");if(pt.alt="",pt.crossOrigin="anonymous",S(pt,[`${o}/logos/Altered-Swirl.svg`]),mt.appendChild(pt),p.appendChild(mt),!(f.bakedFugueLogo&&x==="FUGUE"&&!t.setLogoSource&&!e.set?.hasLogo)){let R=mn(e,t,o);R.revokeUrl&&y.push(R.revokeUrl);let F=n.createElement("img");F.className="ac-card-set-logo",F.alt=e.set?.reference??ce(e.reference??""),F.crossOrigin="anonymous",S(F,R.sources,D=>{F.classList.toggle("is-custom",!!(R.customUrl&&D===R.customUrl))}),p.appendChild(F)}let Xt=ln(e,a),ht=un(e),gt=t.footerCredit??"Altered Fan Content",Co=ht?`${Xt} -  X ${ht} - ${gt}`:`${Xt} - ${gt}`,pe=n.createElement("span");pe.className="ac-card-foot",pe.style.fontSize=H(bn(Co));let Qt=n.createElement("span");if(Qt.className="ac-card-collector",Qt.textContent=Xt,pe.appendChild(Qt),ht){pe.appendChild(n.createTextNode(" -  "));let R=n.createElement("span");R.className="ac-card-artist",R.innerHTML=`<span class="ac-card-pen" aria-hidden="true">${zr}</span> ${te(ht)}`,pe.appendChild(R)}if(gt){pe.appendChild(n.createTextNode(" - "));let R=n.createElement("span");R.className="ac-card-credit",R.textContent=gt,pe.appendChild(R)}p.appendChild(pe);let Zt=!1,ye=0,Sr=0,bt=()=>{if(!(L||Zt)){Zt=!0;try{_n({face:p,effectsEl:Q,flavorEl:Fr,baseEffectPx:Ge,mainLineCount:oe.length,isFlexEffects:dt,echoEl:Le,baseEchoPx:Gt})}finally{Zt=!1}}},xt=()=>{L||(typeof requestAnimationFrame=="function"?(ye&&cancelAnimationFrame(ye),ye=requestAnimationFrame(()=>{ye=0,bt()})):bt())},_t;typeof ResizeObserver<"u"&&(_t=new ResizeObserver(R=>{let F=R[0]?.contentRect?.width??p.clientWidth;F!==Sr&&(Sr=F,xt())}),_t.observe(p));let Br=()=>xt(),Fe="fonts"in n?n.fonts:void 0;Fe?.ready&&Fe.ready.then(()=>xt()),typeof Fe?.addEventListener=="function"&&Fe.addEventListener("loadingdone",Br),xt();let yo=Promise.allSettled(T).then(()=>{L||(bt(),p.dataset.ready="true",t.onReady?.())});return{element:p,ready:yo,updateBgTransform:g,relayout:bt,cleanup:()=>{L=!0;for(let R of _)R();_.length=0,ye&&typeof cancelAnimationFrame=="function"&&(cancelAnimationFrame(ye),ye=0),typeof Fe?.removeEventListener=="function"&&Fe.removeEventListener("loadingdone",Br),_t?.disconnect(),_t=void 0;for(let R of y)try{URL.revokeObjectURL(R)}catch{}}}}function Hn(e,t){if(e.match(/^[a-z]+:\/\//i))return e;if(e.match(/^\/\//))return window.location.protocol+e;if(e.match(/^[a-z]+:/i))return e;let r=document.implementation.createHTMLDocument(),n=r.createElement("base"),o=r.createElement("a");return r.head.appendChild(n),r.body.appendChild(o),t&&(n.href=t),o.href=e,o.href}var Yn=(()=>{let e=0,t=()=>`0000${(Math.random()*36**4<<0).toString(36)}`.slice(-4);return()=>(e+=1,`u${t()}${e}`)})();function se(e){let t=[];for(let r=0,n=e.length;r<n;r++)t.push(e[r]);return t}var Oe=null;function Dt(e={}){return Oe||(e.includeStyleProperties?(Oe=e.includeStyleProperties,Oe):(Oe=se(window.getComputedStyle(document.documentElement)),Oe))}function Ot(e,t){let n=(e.ownerDocument.defaultView||window).getComputedStyle(e).getPropertyValue(t);return n?parseFloat(n.replace("px","")):0}function xa(e){let t=Ot(e,"border-left-width"),r=Ot(e,"border-right-width");return e.clientWidth+t+r}function _a(e){let t=Ot(e,"border-top-width"),r=Ot(e,"border-bottom-width");return e.clientHeight+t+r}function dr(e,t={}){let r=t.width||xa(e),n=t.height||_a(e);return{width:r,height:n}}function qn(){let e,t;try{t=process}catch{}let r=t&&t.env?t.env.devicePixelRatio:null;return r&&(e=parseInt(r,10),Number.isNaN(e)&&(e=1)),e||window.devicePixelRatio||1}var ee=16384;function zn(e){(e.width>ee||e.height>ee)&&(e.width>ee&&e.height>ee?e.width>e.height?(e.height*=ee/e.width,e.width=ee):(e.width*=ee/e.height,e.height=ee):e.width>ee?(e.height*=ee/e.width,e.width=ee):(e.width*=ee/e.height,e.height=ee))}function De(e){return new Promise((t,r)=>{let n=new Image;n.onload=()=>{n.decode().then(()=>{requestAnimationFrame(()=>t(n))})},n.onerror=r,n.crossOrigin="anonymous",n.decoding="async",n.src=e})}async function Ca(e){return Promise.resolve().then(()=>new XMLSerializer().serializeToString(e)).then(encodeURIComponent).then(t=>`data:image/svg+xml;charset=utf-8,${t}`)}async function Wn(e,t,r){let n="http://www.w3.org/2000/svg",o=document.createElementNS(n,"svg"),a=document.createElementNS(n,"foreignObject");return o.setAttribute("width",`${t}`),o.setAttribute("height",`${r}`),o.setAttribute("viewBox",`0 0 ${t} ${r}`),a.setAttribute("width","100%"),a.setAttribute("height","100%"),a.setAttribute("x","0"),a.setAttribute("y","0"),a.setAttribute("externalResourcesRequired","true"),o.appendChild(a),a.appendChild(e),Ca(o)}var V=(e,t)=>{if(e instanceof t)return!0;let r=Object.getPrototypeOf(e);return r===null?!1:r.constructor.name===t.name||V(r,t)};function ya(e){let t=e.getPropertyValue("content");return`${e.cssText} content: '${t.replace(/'|"/g,"")}';`}function Ea(e,t){return Dt(t).map(r=>{let n=e.getPropertyValue(r),o=e.getPropertyPriority(r);return`${r}: ${n}${o?" !important":""};`}).join(" ")}function Ra(e,t,r,n){let o=`.${e}:${t}`,a=r.cssText?ya(r):Ea(r,n);return document.createTextNode(`${o}{${a}}`)}function Vn(e,t,r,n){let o=window.getComputedStyle(e,r),a=o.getPropertyValue("content");if(a===""||a==="none")return;let i=Yn();try{t.className=`${t.className} ${i}`}catch{return}let s=document.createElement("style");s.appendChild(Ra(i,r,o,n)),t.appendChild(s)}function jn(e,t,r){Vn(e,t,":before",r),Vn(e,t,":after",r)}var Gn="application/font-woff",Kn="image/jpeg",wa={woff:Gn,woff2:Gn,ttf:"application/font-truetype",eot:"application/vnd.ms-fontobject",png:"image/png",jpg:Kn,jpeg:Kn,gif:"image/gif",tiff:"image/tiff",svg:"image/svg+xml",webp:"image/webp"};function Ta(e){let t=/\.([^./]*?)$/g.exec(e);return t?t[1]:""}function Ue(e){let t=Ta(e).toLowerCase();return wa[t]||""}function Aa(e){return e.split(/,/)[1]}function lt(e){return e.search(/^(data:)/)!==-1}function pr(e,t){return`data:${t};base64,${e}`}async function hr(e,t,r){let n=await fetch(e,t);if(n.status===404)throw new Error(`Resource "${n.url}" not found`);let o=await n.blob();return new Promise((a,i)=>{let s=new FileReader;s.onerror=i,s.onloadend=()=>{try{a(r({res:n,result:s.result}))}catch(c){i(c)}},s.readAsDataURL(o)})}var mr={};function La(e,t,r){let n=e.replace(/\?.*/,"");return r&&(n=e),/ttf|otf|eot|woff2?/i.test(n)&&(n=n.replace(/.*\//,"")),t?`[${t}]${n}`:n}async function He(e,t,r){let n=La(e,t,r.includeQueryParams);if(mr[n]!=null)return mr[n];r.cacheBust&&(e+=(/\?/.test(e)?"&":"?")+new Date().getTime());let o;try{let a=await hr(e,r.fetchRequestInit,({res:i,result:s})=>(t||(t=i.headers.get("Content-Type")||""),Aa(s)));o=pr(a,t)}catch(a){o=r.imagePlaceholder||"";let i=`Failed to fetch resource: ${e}`;a&&(i=typeof a=="string"?a:a.message),i&&console.warn(i)}return mr[n]=o,o}async function Fa(e){let t=e.toDataURL();return t==="data:,"?e.cloneNode(!1):De(t)}async function Sa(e,t){if(e.currentSrc){let a=document.createElement("canvas"),i=a.getContext("2d");a.width=e.clientWidth,a.height=e.clientHeight,i?.drawImage(e,0,0,a.width,a.height);let s=a.toDataURL();return De(s)}let r=e.poster,n=Ue(r),o=await He(r,n,t);return De(o)}async function Ba(e,t){var r;try{if(!((r=e?.contentDocument)===null||r===void 0)&&r.body)return await ft(e.contentDocument.body,t,!0)}catch{}return e.cloneNode(!1)}async function Ma(e,t){return V(e,HTMLCanvasElement)?Fa(e):V(e,HTMLVideoElement)?Sa(e,t):V(e,HTMLIFrameElement)?Ba(e,t):e.cloneNode(Xn(e))}var ka=e=>e.tagName!=null&&e.tagName.toUpperCase()==="SLOT",Xn=e=>e.tagName!=null&&e.tagName.toUpperCase()==="SVG";async function $a(e,t,r){var n,o;if(Xn(t))return t;let a=[];return ka(e)&&e.assignedNodes?a=se(e.assignedNodes()):V(e,HTMLIFrameElement)&&(!((n=e.contentDocument)===null||n===void 0)&&n.body)?a=se(e.contentDocument.body.childNodes):a=se(((o=e.shadowRoot)!==null&&o!==void 0?o:e).childNodes),a.length===0||V(e,HTMLVideoElement)||await a.reduce((i,s)=>i.then(()=>ft(s,r)).then(c=>{c&&t.appendChild(c)}),Promise.resolve()),t}function Ia(e,t,r){let n=t.style;if(!n)return;let o=window.getComputedStyle(e);o.cssText?(n.cssText=o.cssText,n.transformOrigin=o.transformOrigin):Dt(r).forEach(a=>{let i=o.getPropertyValue(a);a==="font-size"&&i.endsWith("px")&&(i=`${Math.floor(parseFloat(i.substring(0,i.length-2)))-.1}px`),V(e,HTMLIFrameElement)&&a==="display"&&i==="inline"&&(i="block"),a==="d"&&t.getAttribute("d")&&(i=`path(${t.getAttribute("d")})`),n.setProperty(a,i,o.getPropertyPriority(a))})}function Pa(e,t){V(e,HTMLTextAreaElement)&&(t.innerHTML=e.value),V(e,HTMLInputElement)&&t.setAttribute("value",e.value)}function Na(e,t){if(V(e,HTMLSelectElement)){let n=Array.from(t.children).find(o=>e.value===o.getAttribute("value"));n&&n.setAttribute("selected","")}}function va(e,t,r){return V(t,Element)&&(Ia(e,t,r),jn(e,t,r),Pa(e,t),Na(e,t)),t}async function Oa(e,t){let r=e.querySelectorAll?e.querySelectorAll("use"):[];if(r.length===0)return e;let n={};for(let a=0;a<r.length;a++){let s=r[a].getAttribute("xlink:href");if(s){let c=e.querySelector(s),l=document.querySelector(s);!c&&l&&!n[s]&&(n[s]=await ft(l,t,!0))}}let o=Object.values(n);if(o.length){let a="http://www.w3.org/1999/xhtml",i=document.createElementNS(a,"svg");i.setAttribute("xmlns",a),i.style.position="absolute",i.style.width="0",i.style.height="0",i.style.overflow="hidden",i.style.display="none";let s=document.createElementNS(a,"defs");i.appendChild(s);for(let c=0;c<o.length;c++)s.appendChild(o[c]);e.appendChild(i)}return e}async function ft(e,t,r){return!r&&t.filter&&!t.filter(e)?null:Promise.resolve(e).then(n=>Ma(n,t)).then(n=>$a(e,n,t)).then(n=>va(e,n,t)).then(n=>Oa(n,t))}var Qn=/url\((['"]?)([^'"]+?)\1\)/g,Da=/url\([^)]+\)\s*format\((["']?)([^"']+)\1\)/g,Ua=/src:\s*(?:url\([^)]+\)\s*format\([^)]+\)[,;]\s*)+/g;function Ha(e){let t=e.replace(/([.*+?^${}()|\[\]\/\\])/g,"\\$1");return new RegExp(`(url\\(['"]?)(${t})(['"]?\\))`,"g")}function Ya(e){let t=[];return e.replace(Qn,(r,n,o)=>(t.push(o),r)),t.filter(r=>!lt(r))}async function qa(e,t,r,n,o){try{let a=r?Hn(t,r):t,i=Ue(t),s;if(o){let c=await o(a);s=pr(c,i)}else s=await He(a,i,n);return e.replace(Ha(t),`$1${s}$3`)}catch{}return e}function za(e,{preferredFontFormat:t}){return t?e.replace(Ua,r=>{for(;;){let[n,,o]=Da.exec(r)||[];if(!o)return"";if(o===t)return`src: ${n};`}}):e}function gr(e){return e.search(Qn)!==-1}async function Ut(e,t,r){if(!gr(e))return e;let n=za(e,r);return Ya(n).reduce((a,i)=>a.then(s=>qa(s,i,t,r)),Promise.resolve(n))}async function Ye(e,t,r){var n;let o=(n=t.style)===null||n===void 0?void 0:n.getPropertyValue(e);if(o){let a=await Ut(o,null,r);return t.style.setProperty(e,a,t.style.getPropertyPriority(e)),!0}return!1}async function Wa(e,t){await Ye("background",e,t)||await Ye("background-image",e,t),await Ye("mask",e,t)||await Ye("-webkit-mask",e,t)||await Ye("mask-image",e,t)||await Ye("-webkit-mask-image",e,t)}async function Va(e,t){let r=V(e,HTMLImageElement);if(!(r&&!lt(e.src))&&!(V(e,SVGImageElement)&&!lt(e.href.baseVal)))return;let n=r?e.src:e.href.baseVal,o=await He(n,Ue(n),t);await new Promise((a,i)=>{e.onload=a,e.onerror=t.onImageErrorHandler?(...c)=>{try{a(t.onImageErrorHandler(...c))}catch(l){i(l)}}:i;let s=e;s.decode&&(s.decode=a),s.loading==="lazy"&&(s.loading="eager"),r?(e.srcset="",e.src=o):e.href.baseVal=o})}async function ja(e,t){let n=se(e.childNodes).map(o=>br(o,t));await Promise.all(n).then(()=>e)}async function br(e,t){V(e,Element)&&(await Wa(e,t),await Va(e,t),await ja(e,t))}function Zn(e,t){let{style:r}=e;t.backgroundColor&&(r.backgroundColor=t.backgroundColor),t.width&&(r.width=`${t.width}px`),t.height&&(r.height=`${t.height}px`);let n=t.style;return n!=null&&Object.keys(n).forEach(o=>{r[o]=n[o]}),e}var Jn={};async function eo(e){let t=Jn[e];if(t!=null)return t;let n=await(await fetch(e)).text();return t={url:e,cssText:n},Jn[e]=t,t}async function to(e,t){let r=e.cssText,n=/url\(["']?([^"')]+)["']?\)/g,a=(r.match(/url\([^)]+\)/g)||[]).map(async i=>{let s=i.replace(n,"$1");return s.startsWith("https://")||(s=new URL(s,e.url).href),hr(s,t.fetchRequestInit,({result:c})=>(r=r.replace(i,`url(${c})`),[i,c]))});return Promise.all(a).then(()=>r)}function ro(e){if(e==null)return[];let t=[],r=/(\/\*[\s\S]*?\*\/)/gi,n=e.replace(r,""),o=new RegExp("((@.*?keyframes [\\s\\S]*?){([\\s\\S]*?}\\s*?)})","gi");for(;;){let c=o.exec(n);if(c===null)break;t.push(c[0])}n=n.replace(o,"");let a=/@import[\s\S]*?url\([^)]*\)[\s\S]*?;/gi,i="((\\s*?(?:\\/\\*[\\s\\S]*?\\*\\/)?\\s*?@media[\\s\\S]*?){([\\s\\S]*?)}\\s*?})|(([\\s\\S]*?){([\\s\\S]*?)})",s=new RegExp(i,"gi");for(;;){let c=a.exec(n);if(c===null){if(c=s.exec(n),c===null)break;a.lastIndex=s.lastIndex}else s.lastIndex=a.lastIndex;t.push(c[0])}return t}async function Ga(e,t){let r=[],n=[];return e.forEach(o=>{if("cssRules"in o)try{se(o.cssRules||[]).forEach((a,i)=>{if(a.type===CSSRule.IMPORT_RULE){let s=i+1,c=a.href,l=eo(c).then(f=>to(f,t)).then(f=>ro(f).forEach(u=>{try{o.insertRule(u,u.startsWith("@import")?s+=1:o.cssRules.length)}catch(d){console.error("Error inserting rule from remote css",{rule:u,error:d})}})).catch(f=>{console.error("Error loading remote css",f.toString())});n.push(l)}})}catch(a){let i=e.find(s=>s.href==null)||document.styleSheets[0];o.href!=null&&n.push(eo(o.href).then(s=>to(s,t)).then(s=>ro(s).forEach(c=>{i.insertRule(c,i.cssRules.length)})).catch(s=>{console.error("Error loading remote stylesheet",s)})),console.error("Error inlining remote css file",a)}}),Promise.all(n).then(()=>(e.forEach(o=>{if("cssRules"in o)try{se(o.cssRules||[]).forEach(a=>{r.push(a)})}catch(a){console.error(`Error while reading CSS rules from ${o.href}`,a)}}),r))}function Ka(e){return e.filter(t=>t.type===CSSRule.FONT_FACE_RULE).filter(t=>gr(t.style.getPropertyValue("src")))}async function Xa(e,t){if(e.ownerDocument==null)throw new Error("Provided element is not within a Document");let r=se(e.ownerDocument.styleSheets),n=await Ga(r,t);return Ka(n)}function no(e){return e.trim().replace(/["']/g,"")}function Qa(e){let t=new Set;function r(n){(n.style.fontFamily||getComputedStyle(n).fontFamily).split(",").forEach(a=>{t.add(no(a))}),Array.from(n.children).forEach(a=>{a instanceof HTMLElement&&r(a)})}return r(e),t}async function oo(e,t){let r=await Xa(e,t),n=Qa(e);return(await Promise.all(r.filter(a=>n.has(no(a.style.fontFamily))).map(a=>{let i=a.parentStyleSheet?a.parentStyleSheet.href:null;return Ut(a.cssText,i,t)}))).join(`
`)}async function ao(e,t){let r=t.fontEmbedCSS!=null?t.fontEmbedCSS:t.skipFonts?null:await oo(e,t);if(r){let n=document.createElement("style"),o=document.createTextNode(r);n.appendChild(o),e.firstChild?e.insertBefore(n,e.firstChild):e.appendChild(n)}}async function Za(e,t={}){let{width:r,height:n}=dr(e,t),o=await ft(e,t,!0);return await ao(o,t),await br(o,t),Zn(o,t),await Wn(o,r,n)}async function so(e,t={}){let{width:r,height:n}=dr(e,t),o=await Za(e,t),a=await De(o),i=document.createElement("canvas"),s=i.getContext("2d"),c=t.pixelRatio||qn(),l=t.canvasWidth||r,f=t.canvasHeight||n;return i.width=l*c,i.height=f*c,t.skipAutoScale||zn(i),i.style.width=`${l}`,i.style.height=`${f}`,t.backgroundColor&&(s.fillStyle=t.backgroundColor,s.fillRect(0,0,i.width,i.height)),s.drawImage(a,0,0,i.width,i.height),i}var xr=640,_r=227,Ja=5e3,qe=new Map;function es(e){let t="";for(let n=0;n<e.length;n+=32768)t+=String.fromCharCode(...e.subarray(n,n+32768));return btoa(t)}async function ts(e,t="font/woff2"){try{let r=await fetch(e,{mode:"cors"});if(!r.ok)return null;let n=await r.arrayBuffer();return`data:${t};base64,${es(new Uint8Array(n))}`}catch{return null}}function co(e){let t=J(e,K),r=Ee(t,K),n=qe.get(t);if(n)return n;let o;return o=(async()=>{let a=await Promise.all(Ze.map(async s=>({font:s,dataUrl:await ts(`${t}/fonts/${s.woff2}`,s.mime)})));return a.every(s=>!!s.dataUrl)?a.map(({font:s,dataUrl:c})=>`@font-face{font-family:'${s.family}';src:url('${c}') format('${s.format}');font-weight:${s.weight};font-style:${s.style};}`).join(`
`):(qe.get(t)===o&&qe.delete(t),a.some(s=>!!s.dataUrl)?a.map(({font:s,dataUrl:c})=>{if(c)return`@font-face{font-family:'${s.family}';src:url('${c}') format('${s.format}');font-weight:${s.weight};font-style:${s.style};}`;let l=[`url('${r}/fonts/${s.woff2}') format('${s.format}')`];return s.ttf&&l.push(`url('${r}/fonts/${s.ttf}') format('truetype')`),`@font-face{font-family:'${s.family}';src:${l.join(",")};font-weight:${s.weight};font-style:${s.style};font-display:swap;}`}).join(`
`):ve(t))})(),qe.set(t,o),o.catch(a=>{throw qe.get(t)===o&&qe.delete(t),a})}function Cr(e){return new Promise((t,r)=>{let n=new Image;n.crossOrigin="anonymous",n.onload=()=>t(n),n.onerror=()=>r(new Error(`Failed to load image: ${e}`)),n.src=e})}var yr=null;function rs(){if(!yr){let e=new Float32Array(256);for(let t=0;t<256;t++)e[t]=Math.pow(t/255,563/256);yr=e}return yr}function Er(e){if(e<=0)return 0;if(e>=1)return 255;let t=e<=.0031308?12.92*e:1.055*Math.pow(e,1/2.4)-.055;return Math.max(0,Math.min(255,Math.round(t*255)))}function ns(e){let t=e.getContext("2d");if(!t)return;let r=rs(),n=t.getImageData(0,0,e.width,e.height),o=n.data;for(let a=0;a<o.length;a+=4){if(o[a+3]===0)continue;let i=r[o[a]],s=r[o[a+1]],c=r[o[a+2]];o[a]=Er(1.3983*i-.3983*s),o[a+1]=Er(s),o[a+2]=Er(-.0429*s+1.0429*c)}t.putImageData(n,0,0)}function os(e,t){if(typeof File<"u"&&t instanceof File)return!1;let r=(e.reference??"").trim();if(!r||Xe(r)||e.hasCommunityImages)return!1;let n=(e.set?.reference||ce(r)).trim();if(!yt(n))return!1;let o=(t.type??"").toLowerCase();return o===""||o==="image/webp"}async function as(e,t,r){let n=t.illustrationSource;if(n){if(typeof n=="string"){let l=typeof t.adobeRgbSource=="boolean"?t.adobeRgbSource:Ke(n);return{img:await Cr(n),cleanup:()=>{},adobeRgbSource:l,isFallback:!1}}let c=URL.createObjectURL(n);try{let l=await Cr(c),f=typeof t.adobeRgbSource=="boolean"?t.adobeRgbSource:os(e,n);return{img:l,cleanup:()=>URL.revokeObjectURL(c),adobeRgbSource:f,isFallback:!1}}catch(l){throw URL.revokeObjectURL(c),l}}let o=ie(t.locale??e.forge?.lang),a=rt(Ie(e,o)),i=`${r}/img/ALT_OFFICIAL_CARDBACK.png`,s=[...wt(e,a,{cdnUrl:t.cdnUrl,communityCdnUrl:t.communityCdnUrl,locale:o}),i];for(let c of s)try{let l=await Cr(c),f=typeof t.adobeRgbSource=="boolean"?t.adobeRgbSource:Ke(c);return{img:l,cleanup:()=>{},adobeRgbSource:f,isFallback:c===i}}catch{}throw new Error(`No illustration could be loaded for ${e.reference}`)}function ss(e,t,r=U,n=Y){let o=document.createElement("canvas");o.width=r,o.height=n;let a=o.getContext("2d");if(!a)throw new Error("2D canvas context unavailable");let i=e.naturalWidth||e.width||r,s=e.naturalHeight||e.height||n,c=Math.max(r/i,n/s)*(t.zoom/100),l=i*c,f=s*c,u=t.x/100,d=t.y/100,x=(n-f)*d;if(a.fillStyle="#000000",a.fillRect(0,0,r,n),t.flipX){a.save(),a.translate(r,0),a.scale(-1,1);let p=(r-l)*(1-u);a.drawImage(e,p,x,l,f),a.restore()}else{let p=(r-l)*u;a.drawImage(e,p,x,l,f)}return o}function is(e){let t=document.createElement("canvas");t.width=xr,t.height=_r;let r=t.getContext("2d");if(!r)throw new Error("2D canvas context unavailable");let n=e.width,o=Math.round(n*_r/xr),a=Math.round(e.height*.21);return r.drawImage(e,0,a,n,o,0,0,xr,_r),t}function Ht(e,t,r){return new Promise((n,o)=>{e.toBlob(a=>{a?n(a):o(new Error(`Canvas export returned null for ${t}`))},t,r)})}function io(){return new Promise(e=>{typeof requestAnimationFrame=="function"?requestAnimationFrame(()=>e()):setTimeout(e,0)})}async function lo(e,t,r){let n=vt(t.bgTransform??e.artConfig??e.forge?.bgTransform),o=t.assetWebpQuality??.92,{img:a,cleanup:i,adobeRgbSource:s,isFallback:c}=await as(e,t,r),l=null,f=null;try{l=ss(a,c?ae:n,U,Y),s&&ns(l);let u=l.toDataURL("image/png"),d=await Ht(l,"image/webp",o),x;return(e.cardType?.reference??"").trim().toUpperCase()==="HERO"&&(f=is(l),x=await Ht(f,"image/webp",o)),{assetDataUrl:u,assetWebp:d,...x?{heroWebp:x}:{}}}finally{i(),f&&(f.width=0,f.height=0),l&&(l.width=0,l.height=0)}}async function fo(e,t,r,n,o,a){let i=Ie(e,t),s=nt[i].blackBleed,c=a.sdWebpQuality??.9,l=a.hdJpgQuality??.95,f=document.createElement("div");f.style.cssText=`position:fixed;left:-99999px;top:0;width:${U}px;height:${Y}px;overflow:hidden;pointer-events:none;z-index:-1;`;let{onReady:u,onArtStatus:d,...x}=a,p=Te(e,{...x,locale:t,assetsBaseUrl:o,illustrationSource:r,bgTransform:ae,qrNonce:a.qrNonce??!1});p.element.style.width=`${U}px`,p.element.style.height=`${Y}px`,f.appendChild(p.element),document.body.appendChild(f);let y=null,_=null,T;try{await Promise.race([p.ready,new Promise(N=>{T=setTimeout(N,Ja)})]),T!==void 0&&(clearTimeout(T),T=void 0),"fonts"in document&&document.fonts?.ready&&await document.fonts.ready,p.relayout(),await io(),p.relayout(),await io(),y=await so(p.element,{width:U,height:Y,pixelRatio:1,fontEmbedCSS:n,cacheBust:!1});let L=await Ht(y,"image/webp",c);_=document.createElement("canvas"),_.width=U,_.height=Y;let S=_.getContext("2d");if(!S)throw new Error("2D canvas context unavailable");S.fillStyle=s?"#000000":"#ffffff",S.fillRect(0,0,U,Y),S.drawImage(y,0,0,U,Y);let M=await Ht(_,"image/jpeg",l);return{sdWebp:L,hdJpg:M}}finally{T!==void 0&&clearTimeout(T),_&&(_.width=0,_.height=0),y&&(y.width=0,y.height=0),p.cleanup(),f.remove()}}async function uo(e,t={}){let r=J(t.assetsBaseUrl,K),n=ie(t.locale??e.forge?.lang);await Nt(r);let o=await co(r),{assetDataUrl:a,assetWebp:i,heroWebp:s}=await lo(e,{...t,locale:n},r),{sdWebp:c,hdJpg:l}=await fo(e,n,a,o,r,t);return{sdWebp:c,hdJpg:l,assetWebp:i,...s?{heroWebp:s}:{}}}async function mo(e,t={}){let r=J(t.assetsBaseUrl,K),n=t.locales?.length?t.locales:Ur;await Nt(r);let o=await co(r),a=new Map,i,s={},c={};for(let l of n){let f=rt(Ie(e,l)),u=typeof t.illustrationSource=="string"?`src:${t.illustrationSource}`:t.illustrationSource?"blob":`variant:${f}|${e.imagePath?l:"shared"}`,d=a.get(u);d||(d=await lo(e,{...t,locale:l},r),a.set(u,d)),i||(i=d);let{sdWebp:x,hdJpg:p}=await fo(e,l,d.assetDataUrl,o,r,t);s[l]=x,c[l]=p}return{sd:s,hd:c,assetWebp:i.assetWebp,...i.heroWebp?{heroWebp:i.heroWebp}:{}}}var cs=16,ls=500,fs=6,ze=new Me(ls),qt=new Map,wr=new Map,po=new Map,Yt=new WeakMap,Rr=new WeakMap;function Ve(e){return e.trim().toUpperCase()}function We(){if(typeof window>"u")return{};let e=window.AC_CDN_CONFIG,t=window.ALTERED_RENDER_CONFIG;return{...e?.cdnUrl?{cdnUrl:e.cdnUrl}:{},...e?.communityCdnUrl?{communityCdnUrl:e.communityCdnUrl}:{},...e?.cardsApiUrl?{cardsApiUrl:e.cardsApiUrl}:{},...t}}function ho(e){if(Array.isArray(e))return e;if(e&&typeof e=="object"){let t=e;if(Array.isArray(t.cards))return t.cards;if(Array.isArray(t.items))return t.items;if(Array.isArray(t["hydra:member"]))return t["hydra:member"];let r=Object.values(t).filter(n=>!!(n&&typeof n=="object"&&"reference"in n));if(r.length>0)return r}return[]}async function go(e,t,r){let n=encodeURIComponent(t),o=[`${e}/api/cards/reference/${n}?locale=${r}`,`${e}/api/cards?reference=${n}&locale=${r}`];for(let a of o)try{let i=await fetch(a,{headers:{Accept:"application/json"}});if(!i.ok)continue;let s=await i.json();if(s&&typeof s=="object"&&"reference"in s)return s;let c=ho(s),l=Ve(t),f=c.find(u=>Ve(u.reference)===l)??c[0];if(f)return f}catch{}return null}async function us(e,t,r){let n=0,o=Array.from({length:Math.min(t,e.length)},async()=>{for(;n<e.length;){let a=n++;await r(e[a])}});await Promise.all(o)}async function ds(e,t,r){wr.delete(e);let n=qt.get(e)??[];if(qt.delete(e),n.length===0)return;let o=[...new Set(n.map(i=>i.ref))],a=new Map;try{try{let s=await fetch(`${t}/api/cards/batch?locale=${r}`,{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({references:o})});if(s.ok){let c=await s.json();for(let l of ho(c))l?.reference&&a.set(Ve(l.reference),l)}}catch{}let i=o.filter(s=>!a.has(s));i.length>0&&await us(i,fs,async s=>{a.set(s,await go(t,s,r))})}finally{for(let i of n)i.resolve(a.get(i.ref)??null)}}function bo(e,t={}){let r=We(),n=J(t.apiUrl??r.cardsApiUrl,Or),o=ie(t.locale??r.locale),a=Ve(e),i=`${n}|${o}|${a}`,s=ze.get(i);if(s)return s;let f=((t.fetchMode??r.fetchMode??"batch")==="single"?go(n,a,o):new Promise(u=>{let d=`${n}|${o}`,x=qt.get(d)??[];x.push({ref:a,resolve:u}),qt.set(d,x),wr.has(d)||wr.set(d,setTimeout(()=>void ds(d,n,o),cs))})).then(u=>(u===null&&ze.get(i)===f&&ze.delete(i),u)).catch(u=>{throw ze.get(i)===f&&ze.delete(i),u});return ze.set(i,f),f}var ms=`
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
`,ps=typeof HTMLElement<"u"?HTMLElement:class{},Tr=class extends ps{static get observedAttributes(){return["ref","locale","mode","api-url","cdn-url","community-cdn-url","assets-url","fetch-mode","eager"]}_card=null;_handle=null;_qrCleanup=null;_shadowBase="";_renderSeq=0;_shadow;constructor(){super(),this._shadow=this.attachShadow({mode:"open"})}get ref(){return this.getAttribute("ref")??""}set ref(t){this.setAttribute("ref",t)}get locale(){return ie(this.getAttribute("locale")??We().locale)}set locale(t){this.setAttribute("locale",t)}get mode(){return(this.getAttribute("mode")??"").trim().toLowerCase()}set mode(t){this.setAttribute("mode",t)}get card(){return this._card}set card(t){this._card=t,this.isConnected&&this.render()}connectedCallback(){this.render()}disconnectedCallback(){this.disposeHandle()}attributeChangedCallback(t,r,n){r!==n&&this.isConnected&&this.render()}disposeHandle(){this._qrCleanup&&(this._qrCleanup(),this._qrCleanup=null),this._handle&&(this._handle.cleanup(),this._handle=null)}ensureShadowStyles(t){let r=Ee(t,K);if(ct(document,r),this._shadowBase===r)return;this._shadowBase=r;let n=`${ve(r)}
${Ne}
${ms}`;if("adoptedStyleSheets"in this._shadow&&typeof CSSStyleSheet<"u"&&typeof CSSStyleSheet.prototype.replaceSync=="function"){let o=po.get(r);o||(o=new CSSStyleSheet,o.replaceSync(n),po.set(r,o)),this._shadow.adoptedStyleSheets=[o]}else{let o=this._shadow.querySelector("style[data-ac-wc]");o||(o=document.createElement("style"),o.setAttribute("data-ac-wc","true"),this._shadow.appendChild(o)),o.textContent=n}if(!this._shadow.querySelector(`#${Ce}`)){let o=Pt(document,Ce);o.setAttribute("data-ac-wc","true"),this._shadow.appendChild(o)}}clearShadowContent(){for(let t of[...this._shadow.childNodes])t instanceof Element&&t.hasAttribute("data-ac-wc")||this._shadow.removeChild(t)}markReady(t="",r){if(this.dataset.ready="true",!this.querySelector("canvas[data-ac-ready]")){let n=document.createElement("canvas");n.width=1,n.height=1,n.hidden=!0,n.setAttribute("aria-hidden","true"),n.dataset.acReady="true",this.appendChild(n)}this.dispatchEvent(new CustomEvent("card-rendered",{detail:{reference:r||this.ref,frameType:t},bubbles:!0}))}renderQrCodeOnly(t,r,n,o,a){let i=document.createElement("div");i.className="ac-wc-prebuilt";let s=document.createElement("img");s.className="ac-wc-prebuilt-img",s.alt=q(r.name,n)||r.reference,s.crossOrigin="anonymous",this.hasAttribute("eager")&&s.setAttribute("fetchpriority","high");let c=(r.hasCommunityImages?er(r.reference,{locale:n,cdnUrl:o,communityCdnUrl:a,hasCommunityImages:!0,imageVersion:r.imageVersion}):q(r.imagePath,n))||er(r.reference,{locale:n,cdnUrl:o,communityCdnUrl:a,hasCommunityImages:r.hasCommunityImages,imageVersion:r.imageVersion}),l=we(r),f=$t(r.reference,l,!1),u=document.createElement("div");u.className="ac-card-qr",u.innerHTML=ur(f);let d=()=>{t!==this._renderSeq||!this.isConnected||this.markReady("qrcode",r.reference)},x=()=>{s.removeEventListener("load",d),s.removeEventListener("error",d)};s.addEventListener("load",d,{once:!0}),s.addEventListener("error",d,{once:!0}),this._qrCleanup=x,s.src=c,i.appendChild(s),i.appendChild(u),this.clearShadowContent(),this._shadow.appendChild(i)}async render(){let t=++this._renderSeq,r=We(),n=J(this.getAttribute("assets-url")??r.assetsBaseUrl,K),o=J(this.getAttribute("cdn-url")??r.cdnUrl,Ct),a=this.getAttribute("community-cdn-url")??r.communityCdnUrl,i=this.getAttribute("api-url")??r.cardsApiUrl,s=this.locale;this.ensureShadowStyles(n),delete this.dataset.ready,this.disposeHandle();let c=this._card,l=this.ref.trim();if(!c||l&&Ve(c.reference)!==Ve(l)){if(!l){this.clearShadowContent();return}this.clearShadowContent();let u=document.createElement("div");if(u.className="ac-wc-loading",this._shadow.appendChild(u),c=await bo(l,{apiUrl:i,locale:s,fetchMode:this.getAttribute("fetch-mode")??void 0}),t!==this._renderSeq||!this.isConnected)return;c||(c={reference:l})}if(this.mode==="qrcode"){this.renderQrCodeOnly(t,c,s,o,a);return}let f=Te(c,{locale:s,assetsBaseUrl:n,cdnUrl:o,communityCdnUrl:a,eager:this.hasAttribute("eager")});if(t!==this._renderSeq||!this.isConnected){f.cleanup();return}this._handle=f,this.clearShadowContent(),this._shadow.appendChild(f.element),await f.ready,!(t!==this._renderSeq||!this.isConnected)&&this.markReady(f.element.dataset.frameType??"",c.reference)}};function Ar(e="altered-card"){typeof customElements<"u"&&!customElements.get(e)&&customElements.define(e,Tr)}var xo={version:"1.0.0",init(e={}){typeof window<"u"&&(window.ALTERED_RENDER_CONFIG={...window.ALTERED_RENDER_CONFIG,...e}),Ar()},render(e,t={}){let r=We();return Te(e,{assetsBaseUrl:r.assetsBaseUrl,cdnUrl:r.cdnUrl,communityCdnUrl:r.communityCdnUrl,locale:r.locale,...t})},mount(e,t,r={}){Yt.get(e)?.cleanup();let n=We(),o=Te(t,{assetsBaseUrl:n.assetsBaseUrl,cdnUrl:n.cdnUrl,communityCdnUrl:n.communityCdnUrl,locale:n.locale,...r});return Yt.set(e,o),e.replaceChildren(o.element),o},async mountFromApi(e,t,r={}){let n=(Rr.get(e)??0)+1;Rr.set(e,n);let o=We(),a={assetsBaseUrl:o.assetsBaseUrl,cdnUrl:o.cdnUrl,communityCdnUrl:o.communityCdnUrl,locale:o.locale,apiUrl:o.cardsApiUrl,...r},i=await bo(t,{apiUrl:a.apiUrl,locale:a.locale})??{reference:t};if(Rr.get(e)!==n)return null;Yt.get(e)?.cleanup();let s=Te(i,a);return Yt.set(e,s),e.replaceChildren(s.element),s},exportImages(e,t={}){return uo(e,t)},exportLocales(e,t={}){return mo(e,t)},DEFAULT_ART_CONFIG:Mr,communitySetLogoUrl:Tt,isAdobeRgbCdnSet:yt,pickCanonicalCommon:kr,toCardRenderDataFromApi:$r};typeof window<"u"&&(window.AlteredRender=xo,Ar());})();
