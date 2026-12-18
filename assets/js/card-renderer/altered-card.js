"use strict";(()=>{var fe={zoom:100,x:50,y:50,flipX:!1};var hr=fe;function pr(e,t){let r=(e??[]).filter(o=>o&&o.rarityReference==="C");if(r.length===0)return null;let n=t?.setReference??"";if(n){let o=r.find(a=>a.setReference===n&&a.productReference==="B"&&!a.reprintOf)??r.find(a=>a.setReference===n);if(o)return o}return r.find(o=>o.productReference==="B"&&!o.reprintOf)??r[0]??null}function gr(e,t,r,n){let o=e?.family??{},a=e?.print,s=(t?.cardTypes??[]).find(l=>l.reference===o.cardTypeReference),i=new Map((t?.cardSubTypes??[]).map(l=>[l.reference,l])),c=e?.artist?.nickName??"";return{reference:a?.reference??"",name:o.name??{},faction:{code:a?.factionReference??""},cardType:{reference:o.cardTypeReference??"",...s?.name?{name:s.name}:{}},cardSubTypes:(o.subTypes??[]).map(l=>{let u=i.get(l);return u?.name?{reference:l,name:u.name}:{reference:l}}),cardRarity:{reference:a?.rarityReference??"C"},mainCost:a?.mainCost??null,recallCost:a?.recallCost??null,forestPower:a?.forestPower??null,mountainPower:a?.mountainPower??null,oceanPower:a?.oceanPower??null,reserve:a?.reserve??null,permanent:a?.permanent??null,mainEffect:e?.mainEffect??{},echoEffect:e?.echoEffect??{},flavorText:o.flavorText??{},collectorNumberFormatted:a?.collectorNumberFormatted??null,artists:c?[{name:c}]:[],hasCommunityImages:a?.hasCommunityImages,imageVersion:a?.imageVersion,artConfig:n??a?.artConfig??null,set:r?{reference:r.reference,name:r.name,hasLogo:r.hasLogo,logoVersion:r.logoVersion,logoExtension:r.logoExtension??void 0}:{reference:a?.setReference??""}}}var Ht="https://cdn.alteredcore.org",Dn=["en","fr","es","de","it"],Un=new Set(["CORE","COREKS","ALIZE","BISE","CYCLONE","EOLE"]),Hn=/(?:^|\/)(?:illustrations|cards\/assets)\/([A-Z0-9]+)\/[^/?#]+\.webp(?:[?#]|$)/i;function Ie(e){if(!e||/^data:|^blob:/i.test(e)||/\/community\//i.test(e))return!1;let t=Hn.exec(e);return t?Un.has(t[1].toUpperCase()):!1}var Yn={en:"en_US",fr:"fr_FR",es:"es_ES",de:"de_DE",it:"it_IT"};function oe(e){let t=(e??"en").trim().toLowerCase().slice(0,2);return Dn.includes(t)?t:"en"}function z(e,t="en"){if(e==null)return"";if(typeof e=="string")return e;let r=oe(t),n=Yn[r];return e[r]||e[n]||e.en||e.en_US||Object.values(e).find(o=>typeof o=="string"&&o.length>0)||""}var xr=/^((?:ALT|FAN)_([A-Z0-9]+)_[A-Z]+_[A-Z]{2}_\d+)_U(?:_\d+)?$/i;function _e(e){return e.trim().split("_")[1]??""}function br(e){return e.trim().split("_")[3]??""}function Xn(e){return e.trim().toUpperCase().startsWith("FAN_")}function qn(e){return xr.test(e.trim())}function zn(e){return xr.exec(e.trim())?.[1]??null}function Kn(e){return e.trim().replace(/_U_\d+$/i,"_U")}function wr(e){switch(/_([CRUE])\d*(?:_\d+)?$/i.exec(e.trim())?.[1]?.toUpperCase()){case"R":return"RARE";case"U":return"UNIQUE";case"E":return"EXALTED";default:return"COMMON"}}function Ut(e,t,r){let n=typeof r=="number"&&Number.isFinite(r)&&r>0?Math.floor(r):0;return n>0?`${e}_v${n}.${t}`:`${e}.${t}`}function Vn(e,t){return t&&t>0?`${e}?v=${t}`:e}function $e(e){return(e&&e.trim()?e:Ht).replace(/\/+$/,"")}function Yt(e,t={}){let r=oe(t.locale),n=_e(e);return t.hasCommunityImages?`${$e(t.communityCdnUrl??t.cdnUrl)}/${Ut(`community/cards/${r}/${n}/${e}`,"webp",t.imageVersion)}`:`${$e(t.cdnUrl)}/cards/${r}/${n}/${e}.webp`}function ut(e,t="T1",r={}){let n=(e.reference??"").trim(),o=e.set?.reference||_e(n),a=r.hasCommunityImages??e.hasCommunityImages??!1,s=r.imageVersion??e.imageVersion??0,i=$e(r.communityCdnUrl??r.cdnUrl),c=$e(r.cdnUrl),l=[];if(a&&n&&o){let f=Kn(n);l.push(`${i}/${Ut(`community/cards/assets/${o}/${f}`,"webp",s)}`,`${i}/${Ut(`community/illustrations/${o}/${f}_FRAMELESS_${t}`,"webp",s)}`)}if(qn(n)){let f=zn(n);f&&o&&(l.push(`${c}/illustrations/${o}/${f}_U_FRAMELESS_${t}.webp`),o==="COREKS"&&l.push(`${c}/illustrations/CORE/${f.replace("_COREKS_","_CORE_")}_U_FRAMELESS_${t}.webp`),t!=="T1"&&l.push(`${c}/illustrations/${o}/${f}_U_FRAMELESS_T1.webp`),l.push(`${c}/cards/assets/${o}/${f}_U.webp`))}else if(n&&o){let f=n.split("_"),d=f.length>=6?`${f.slice(0,5).join("_")}_${f[5].charAt(0)}`:n;if(!Xn(n)){if(l.push(`${c}/illustrations/${o}/${d}_FRAMELESS_${t}.webp`),o==="COREKS"){let w=d.replace("_COREKS_","_CORE_");l.push(`${c}/illustrations/CORE/${w}_FRAMELESS_${t}.webp`)}if(t!=="T1"&&(l.push(`${c}/illustrations/${o}/${d}_FRAMELESS_T1.webp`),o==="COREKS")){let w=d.replace("_COREKS_","_CORE_");l.push(`${c}/illustrations/CORE/${w}_FRAMELESS_T1.webp`)}l.push(`${c}/cards/assets/${o}/${n}.webp`)}}if(Array.isArray(e.assets))for(let f of e.assets)typeof f=="string"&&f.length>0&&!l.includes(f)&&l.push(f);let u=z(e.imagePath,r.locale);return u&&!l.includes(u)&&l.push(u),[...new Set(l)]}function Cr(e,t={}){let r=e?.reference,n=t.setHasLogo??e?.hasLogo??!1;if(!r||!n)return null;let o=(t.setLogoExtension??e?.logoExtension??"svg").replace(/^\./,"").toLowerCase(),a=t.setLogoVersion??e?.logoVersion??0,s=$e(t.communityCdnUrl??t.cdnUrl);return Vn(`${s}/community/assets/logos/${r}.${o}`,a)}var Wn={R:{glyph:"\uE024",scale:1,title:"Reserve"},J:{glyph:"\uE026",scale:.88,title:"Play"},H:{glyph:"\uE023",scale:.96,title:"Hand"},T:{glyph:"\uE027",scale:.98,title:"Exhaust"},D:{glyph:"\uE029",scale:1.12,title:"Discard from Reserve"},O:{glyph:"\uE02D",scale:.96,title:"Ocean"},M:{glyph:"\uE025",scale:.96,title:"Mountain"},V:{glyph:"\uE037",scale:.96,title:"Forest"},I:{glyph:"\uE02F",scale:.86,title:"Initiative"}},_r="\uE02E",yr={0:"\uE022",1:"\uE01B",2:"\uE01A",3:"\uE019",4:"\uE020",5:"\uE01C",6:"\uE01E",7:"\uE01D",8:"\uE01F",9:"\uE021",X:"\uE02C"},jn=.87,Gn=/\[\[(.*?)\]\]|\[\]|\[(.*?)\]|\{([A-Za-z0-9])\}|[()#]/g,Qn=65,Zn=55,Jn=/^\s*#?\[{1,2}(?:Completed|Accomplie|Completada|Vollbracht|Eseguita)\]{1,2}/i;function qt(e){return e.replace(/#/g,"").replace(/\{[A-Za-z0-9]\}/g,"X").replace(/\[\]/g,"").replace(/\r?\n| {2,}/g," ").trim().length}function Oe(e){if(!e?.trim())return{main:"",completed:""};let t=e.split(/  |\r?\n/),r=t.findIndex(n=>Jn.test(n));return r===-1?{main:e,completed:""}:{main:t.slice(0,r).join(`
`).trim(),completed:t.slice(r).join(`
`).trim()}}function Ee(e){return e?.trim()?e.split(/  |\r?\n/).map(to).filter(t=>t.some(r=>r.kind!=="text"||r.text.trim().length>0)):[]}function eo(e){let t=new Map,r=0,n=-1;for(let o=0;o<e.length;o++){let a=e[o];if(a==="(")r===0&&(n=o),r++;else if(a===")"&&r>0&&(r--,r===0&&n!==-1)){let s=e.slice(n+1,o).replace(/#/g,"").replace(/\[\]/g," ").replace(/\[|\]/g,"").replace(/\{[A-Za-z0-9]\}/g,"X").trim();(/\s/.test(s)||s.length>=12)&&t.set(n,o),n=-1}}return t}function to(e){let t=[],r=eo(e),n=0,o=-1,a=!1,s=(c,l={})=>{if(!c)return;let u=o!==-1,f={...l,...n>0||u?{italic:!0}:{},...u?{reminder:!0}:{},...a?{gold:!0}:{}},d=t[t.length-1];d?.kind==="text"&&ro(d,f)?d.text+=c:t.push({kind:"text",text:c,...f})},i=0;for(let c of e.matchAll(Gn)){let l=c.index??0;s(e.slice(i,l)),i=l+c[0].length;let[u,f,d,w]=c,b=o!==-1;if(f!==void 0)s(f,{bold:!0,underline:!0});else if(u==="[]")s(" ");else if(d!==void 0)s(d,{bold:!0});else if(u==="#")a?a=!1:e.indexOf("#",i)!==-1?a=!0:s("#");else if(w!==void 0){let T=w.toUpperCase(),C=Wn[T];C?t.push({kind:"icon",...C,...a?{gold:!0}:{},...b?{reminder:!0}:{}}):yr[T]?t.push({kind:"number",glyph:yr[T],text:T,...a?{gold:!0}:{},...b?{reminder:!0}:{}}):s(w,{bold:!0})}else if(u==="("){let T=r.get(l);T!==void 0?(o=T,n++,s("(")):(s("("),n++)}else o===l?(s(")"),n=Math.max(0,n-1),o=-1):(n=Math.max(0,n-1),s(")"))}return s(e.slice(i)),t}function ro(e,t){return!!e.bold==!!t.bold&&!!e.italic==!!t.italic&&!!e.underline==!!t.underline&&!!e.gold==!!t.gold&&!!e.reminder==!!t.reminder}var no={"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"};function ve(e){return e.replace(/[&<>"']/g,t=>no[t])}function dt(e){return e.map(t=>`<span class="ac-card-line">${t.map(oo).join("")}</span>`).join("")}function oo(e){if(e.kind==="icon"){let r=ve(e.title),n=["glyph",e.reminder&&"rem",e.gold&&"gold"].filter(Boolean).join(" "),o=e.reminder?+(e.scale*jn).toFixed(3):e.scale;return`<span class="${n}" role="img" style="font-size:${o}em" aria-label="${r}" title="${r}">${ve(e.glyph)}</span>`}if(e.kind==="number")return`<span class="${["num",e.reminder&&"rem",e.gold&&"gold"].filter(Boolean).join(" ")}" role="img" aria-label="${ve(e.text)}">${ve(e.glyph)}</span>`;let t=[e.bold&&"b",e.italic&&"i",e.reminder&&"rem",e.underline&&"u",e.gold&&"gold"].filter(Boolean).join(" ");return`<span${t?` class="${t}"`:""}>${ve(e.text)}</span>`}function zt(e){return e.reduce((r,n)=>r+n.reduce((o,a)=>o+(a.kind==="text"?a.text.length:1),0),0)+Math.max(0,e.length-1)}function De(e,t="en"){return e?(Array.isArray(e)?e:[e]).map(n=>z(n,t)).filter(Boolean).join("  "):""}function Xt(e,t,r){return r.reduce((n,[o,a])=>e>=o?a:n,t)}function Er(e,t=1,r=31,n=!1){if(n){let s=e+Math.max(0,t-1)*32,i=Xt(s,28,[[75,25],[105,22],[135,20],[175,18],[220,16]]);return Math.min(r,i)}let o=e+Math.max(0,t-3)*Qn,a=Xt(o,31,[[180,28],[250,25],[330,22],[420,19],[520,17],[640,15]]);return Math.min(r,a)}function Rr(e,t=1){let r=e+Math.max(0,t-2)*Zn;return Xt(r,25,[[120,22],[180,19],[250,16],[330,14]])}var U=744,K=1039,Tr=["AX","BR","LY","MU","OR","YZ","NE"],Lr=/_(?:OR_85|BR_105|AX_130)_C(?:_\d+)?$/i,ao=4,Ar={axiom:"AX",ax:"AX",bravos:"BR",br:"BR",lyra:"LY",ly:"LY",muna:"MU",mu:"MU",ordis:"OR",or:"OR",yzmir:"YZ",yz:"YZ","no faction":"NE",neutral:"NE",neutre:"NE",ne:"NE"},so={AX:"Axiom",BR:"Bravos",LY:"Lyra",MU:"Muna",OR:"Ordis",YZ:"Yzmir",NE:""},Mr=new Set(["ALIZE","BISE","CORE","COREKS","CYCLONE","DUSTER","EOLE","FUGUE"]),Br={landmark:{en:"(Play me in your Landmarks. I can't gain Fleeting.)",fr:"(Jouez-moi dans vos Rep\xE8res. Je ne peux pas gagner Fugace.)",es:"(Ju\xE9game en tus hitos. No puedo ganar Fugacidad.)",de:"(Spiele mich in deinen Wahrzeichen-Bereich. Ich kann nicht Verg\xE4nglich erhalten.)",it:"(Giocami nei tuoi Fulcri. Non posso ottenere Fugace.)"},expedition:{en:"(Play me in one of your Expeditions. If my Expedition moves forward, I go to Reserve at Rest.)",fr:"(Jouez-moi dans l'une de vos Exp\xE9ditions. Si mon Exp\xE9dition avance, je vais en R\xE9serve au Repos.)",es:"(Ju\xE9game en una de tus expediciones. Si mi expedici\xF3n avanza, voy a la reserva agotado.)",de:"(Spiele mich in eine deiner Expeditionen. Wenn meine Expedition vorr\xFCckt, gehe ich ersch\xF6pft in die Reserve.)",it:"(Giocami in una delle tue spedizioni. Se la mia spedizione avanza, vado nella Riserva esaurito.)"},feat:{en:"(Play me in your Landmarks. I can't gain Fleeting. Complete me to unlock my last effect.)",fr:"(Jouez-moi dans vos Rep\xE8res. Je ne peux pas gagner Fugace. Accomplissez-moi pour d\xE9bloquer mon dernier effet.)",es:"(Ju\xE9game en tus hitos. No puedo ganar Fugacidad. Compl\xE9tame para desbloquear mi \xFAltimo efecto.)",de:"(Spiele mich in deinen Wahrzeichen-Bereich. Ich kann nicht Verg\xE4nglich erhalten. Vollbringe mich, um meinen letzten Effekt freizuschalten.)",it:"(Giocami nei tuoi Fulcri. Non posso ottenere Fugace. Eseguimi per sbloccare il mio ultimo effetto.)"},token_landmark:{en:"(I'm created in Landmarks by other cards. If I would go anywhere else, remove me from the game.)",fr:"(Je suis cr\xE9\xE9 dans les Rep\xE8res par d'autres cartes. Si je vais dans une autre zone, retirez-moi du jeu.)",es:"(Soy creado en los hitos por otras cartas. Si fuera a ir a cualquier otra zona, ret\xEDrame del juego.)",de:"(Ich werde von anderen Karten im Wahrzeichen-Bereich erschaffen. Falls ich woanders hingehen w\xFCrde, entferne mich aus dem Spiel.)",it:"(Vengo creato nei Fulcri da altre carte. Se dovessi andare altrove, rimuovimi dal gioco.)"}};function kr(e,t){return Br[e][t]??Br[e].en}var Fr={en:{reserve:"RESERVE",landmarks:"LANDMARKS"},fr:{reserve:"R\xC9SERVE",landmarks:"REP\xC8RES"},es:{reserve:"RESERVA",landmarks:"HITOS"},de:{reserve:"RESERVE",landmarks:"WAHRZEICHEN"},it:{reserve:"RISERVA",landmarks:"FULCRI"}};function Nr(e){return Fr[e]??Fr.en}function mt(e){let t=e.faction?.code?.trim().toUpperCase();if(t&&Tr.includes(t))return t;let r=e.faction?.name?.trim().toLowerCase();if(r&&Ar[r])return Ar[r];let n=br(e.reference??"").toUpperCase();return Tr.includes(n)?n:"AX"}function xe(e){let t=(e.cardRarity?.reference??e.rarity?.reference??wr(e.reference??"")).trim().toUpperCase();return t==="RARE"||t==="R"||t==="R1"||t==="R2"?"RARE":t==="EXALTED"||t==="E"?"EXALTED":t==="UNIQUE"||t==="U"?"UNIQUE":"COMMON"}function Re(e){return(e.cardType?.reference??"").trim().toUpperCase()}function Pr(e,t){let r=t.toUpperCase();return(e.cardSubTypes??[]).some(n=>(n.reference??"").trim().toUpperCase()===r)}function io(e){return/_R2(?:_|$)/i.test(e.trim())}function $r(e){let t=Re(e);return(t==="PERMANENT"||t==="LANDMARK_PERMANENT")&&Pr(e,"FEAT")}function Kt(e){let t=Re(e);return t==="EXPEDITION_PERMANENT"||(t==="PERMANENT"||t==="LANDMARK_PERMANENT")&&Pr(e,"EXPEDITION")}function Sr(e){let t=Re(e);return!Kt(e)&&!$r(e)&&(t==="PERMANENT"||t==="LANDMARK_PERMANENT")}function co(e){return Re(e)==="TOKEN"&&typeof e.recallCost=="number"&&Number.isFinite(e.recallCost)&&e.recallCost>0}function Ue(e,t="en"){let r=e.forge?.frameType;if(r&&r in He)return r;let n=Re(e),o=mt(e),a=xe(e),s=z(e.mainEffect,t),i=qt(s),c=Ee(s).length,l=De(e.echoEffect,t).trim().length>0,u=i>=200||c>=ao,f=l?u?2:1:u?4:3,d=i>=155||c>=3,w=l?d?2:1:d?4:3;if(n==="HERO")return"hero_c_1";if(n==="TOKEN_LANDMARK_PERMANENT")return o==="NE"?"tok_ne_perm":"tok_perm";if(n==="TOKEN_MANA")return"tok_mana";if(n==="TOKEN"){if(co(e))return i>=70||c>=2?"tok_recall_2":"tok_recall_1";let T=i>=100||c>=3;return o==="NE"?T?"tok_ne_2":"tok_ne_1":T?"tok_c_2":"tok_c_1"}if(a==="UNIQUE")return`char_u_${f}`;if($r(e)){let T=Oe(s),C=qt(T.main),B=Ee(T.main).length,L=C>=135||B>=3?2:1;return a==="EXALTED"?`feat_e_${L}`:a==="RARE"?io(e.reference??"")?`feat_r_oof_${L}`:`feat_r_${L}`:`feat_c_${L}`}if(a==="EXALTED")return Sr(e)?o==="AX"||o==="OR"?`perm_e_${w}`:`perm_r_${w}`:Kt(e)?`expperm_r_${w}`:n==="SPELL"?`spell_e_${f}`:`char_e_${f}`;let b=a==="RARE"?"r":"c";return Kt(e)?`expperm_${b}_${w}`:Sr(e)?`perm_${b}_${w}`:n==="SPELL"?`spell_${b}_${f}`:`char_${b}_${f}`}function ht(e){return e.endsWith("_2")?"T2":e.endsWith("_3")?"T3":e.endsWith("_4")?"T4":"T1"}var He={char_c_1:{category:"character",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},char_c_2:{category:"character",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:53.6,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},char_c_3:{category:"character",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},char_c_4:{category:"character",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.3,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},char_r_1:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},char_r_2:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:53.6,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},char_r_3:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},char_r_4:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.3,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},char_u_1:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.1,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},char_u_2:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:53,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},char_u_3:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.5,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},char_u_4:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:62.7,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},char_e_1:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:7,boxTop:61.4,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},char_e_2:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:7,boxTop:53.8,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},char_e_3:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:7,boxTop:69.1,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},char_e_4:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:7,boxTop:61.6,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},perm_c_1:{category:"landpermanent",blackBleed:!0,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:68.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},perm_c_2:{category:"landpermanent",blackBleed:!0,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:61.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},perm_c_3:{category:"landpermanent",blackBleed:!0,cardNameY:58.4,cardTypeY:62.4,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},perm_c_4:{category:"landpermanent",blackBleed:!0,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27},perm_r_1:{category:"landpermanent",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:68.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},perm_r_2:{category:"landpermanent",blackBleed:!1,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:61.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},perm_r_3:{category:"landpermanent",blackBleed:!1,cardNameY:58.4,cardTypeY:62.4,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},perm_r_4:{category:"landpermanent",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27},perm_e_1:{category:"landpermanent",blackBleed:!1,cardNameY:58.4,cardTypeY:62.4,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.7,permanentTextColor:"#FFFFFF",permanentReminderKind:"landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,bakedFugueLogo:!0,maxEffectPx:27,compactNarrow:!0},perm_e_2:{category:"landpermanent",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#FFFFFF",permanentReminderKind:"landmark",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,bakedFugueLogo:!0,maxEffectPx:27},perm_e_3:{category:"landpermanent",blackBleed:!1,cardNameY:58.4,cardTypeY:62.4,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.7,permanentTextColor:"#FFFFFF",permanentReminderKind:"landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,bakedFugueLogo:!0,maxEffectPx:27,compactNarrow:!0},perm_e_4:{category:"landpermanent",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#FFFFFF",permanentReminderKind:"landmark",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,bakedFugueLogo:!0,maxEffectPx:27},expperm_c_1:{category:"exppermanent",blackBleed:!0,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:68.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},expperm_c_2:{category:"exppermanent",blackBleed:!0,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:61.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},expperm_c_3:{category:"exppermanent",blackBleed:!0,cardNameY:58.4,cardTypeY:62.4,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},expperm_c_4:{category:"exppermanent",blackBleed:!0,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27},expperm_r_1:{category:"exppermanent",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:68.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},expperm_r_2:{category:"exppermanent",blackBleed:!1,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:61.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},expperm_r_3:{category:"exppermanent",blackBleed:!1,cardNameY:58.4,cardTypeY:62.4,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},expperm_r_4:{category:"exppermanent",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27},feat_c_1:{category:"feat",blackBleed:!0,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:68.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_c_2:{category:"feat",blackBleed:!0,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:61.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_r_1:{category:"feat",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:68.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_r_2:{category:"feat",blackBleed:!1,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:61.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_r_oof_1:{category:"feat",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:68.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_r_oof_2:{category:"feat",blackBleed:!1,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:61.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_e_1:{category:"feat",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#FFFFFF",permanentReminderKind:"feat",effectsX:8,boxTop:68.9,boxBottom:81.7,effectsColor:"#FFFFFF",hasEchoBox:!0,maxEffectPx:27},feat_e_2:{category:"feat",blackBleed:!1,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#FFFFFF",permanentReminderKind:"feat",effectsX:8,boxTop:61.9,boxBottom:81.7,effectsColor:"#FFFFFF",hasEchoBox:!0,maxEffectPx:27},spell_c_1:{category:"spell",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},spell_c_2:{category:"spell",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:53.6,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},spell_c_3:{category:"spell",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},spell_c_4:{category:"spell",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},spell_r_1:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},spell_r_2:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:53.6,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},spell_r_3:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},spell_r_4:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},spell_e_1:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0,exaltedSpellPanel:!0},spell_e_2:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:53.6,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0,exaltedSpellPanel:!0},spell_e_3:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,exaltedSpellPanel:!0},spell_e_4:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.3,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,exaltedSpellPanel:!0},hero_c_1:{category:"hero",blackBleed:!1,cardNameY:9.15,cardTypeY:13.45,showMainCost:!1,showRecallCost:!1,showBiomes:!1,showHeroStats:!0,effectsX:8,boxTop:68.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},tok_c_1:{category:"token",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!1,showRecallCost:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:80.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},tok_c_2:{category:"token",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!1,showRecallCost:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},tok_recall_1:{category:"token",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!1,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:80.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},tok_recall_2:{category:"token",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!1,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},tok_perm:{category:"token",blackBleed:!0,cardNameY:58.4,cardTypeY:62.4,showMainCost:!1,showRecallCost:!1,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"token_landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},tok_ne_1:{category:"token",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!1,showRecallCost:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:80.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},tok_ne_2:{category:"token",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!1,showRecallCost:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},tok_mana:{category:"token",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!1,showRecallCost:!1,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:80.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},tok_ne_perm:{category:"token",blackBleed:!0,cardNameY:58.4,cardTypeY:62.4,showMainCost:!1,showRecallCost:!1,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"token_landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0}};function Ir(e,t){if(t==="tok_mana")return"frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_MANA.png";if(e==="NE"){if(t==="tok_ne_perm"||t==="tok_perm")return"frames/OFFICIAL/NE/ALT_NE_FRAME_TOKEN-PERMANENT.png";if(t==="tok_ne_2"||t==="tok_c_2")return"frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_T3.png";if(t.startsWith("tok_"))return"frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_T0.png";e="AX"}let r=e,n=t.slice(-1);return t.startsWith("char_c_")?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_CHARACTER_T${n}.png`:t.startsWith("char_r_")?`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_CHARACTER_T${n}.png`:t.startsWith("char_u_")?`frames/OFFICIAL/${r}/ALT_${r}_U_FRAME_CHARACTER_T${n}.png`:t.startsWith("char_e_")?`frames/OFFICIAL/${r}/ALT_${r}_E_FRAME_EXALTED_CHARACTER_T${n}.png`:t.startsWith("perm_c_")?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_PERMANENT_T${n}.png`:t.startsWith("perm_r_")?`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_PERMANENT_T${n}.png`:t.startsWith("perm_e_")?r==="AX"||r==="OR"?`frames/OFFICIAL/${r}/ALT_${r}_E_FRAME_EXALTED_PERMANENT_T${n}.png`:`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_PERMANENT_T${n}.png`:t.startsWith("expperm_c_")?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_PERMANENT_T${n}.png`:t.startsWith("expperm_r_")?`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_PERMANENT_T${n}.png`:t==="feat_c_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_C_T1.png`:t==="feat_c_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_C_T2.png`:t==="feat_r_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_R_T1.png`:t==="feat_r_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_R_T2.png`:t==="feat_r_oof_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_R_F${r}_T1.png`:t==="feat_r_oof_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_R_F${r}_T2.png`:t==="feat_e_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_E_T1.png`:t==="feat_e_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_E_T2.png`:t.startsWith("spell_c_")?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_SPELL_T${n}.png`:t.startsWith("spell_r_")?`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_SPELL_T${n}.png`:t.startsWith("spell_e_")?`frames/OFFICIAL/${r}/ALT_${r}_E_FRAME_SPELL_FULL.png`:t==="hero_c_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_HERO.png`:t==="tok_c_1"||t==="tok_ne_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_TOKEN_T0.png`:t==="tok_c_2"||t==="tok_ne_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_TOKEN_T3.png`:t==="tok_recall_1"?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_TOKEN_RECALL_T0.png`:t==="tok_recall_2"?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_TOKEN_RECALL_T3.png`:t==="tok_perm"||t==="tok_ne_perm"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_TOKEN-PERMANENT.png`:`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_CHARACTER_T1.png`}function vr(e){let t=e.filter(a=>a>0),r=Math.max(...e),n=t.length?Math.min(...t):null,o=e.every(a=>a>0);return e.map(a=>a===0?"zero":a===r&&e.filter(s=>s===r).length===1&&t.length>=2?"best":a===n&&t.filter(s=>s===n).length===1&&o?"small":"normal")}var Or={zero:"ZERO",small:"SMALL",normal:"MID",best:"BIG"},pt=[{key:"forest",file:"FOREST",row:"f",label:"Forest"},{key:"mountain",file:"MOUNTAIN",row:"m",label:"Mountain"},{key:"ocean",file:"OCEAN",row:"o",label:"Ocean"}];function Dr(e,t){let r=e.collectorNumberFormatedId??e.collectorNumberFormatted;if(r){let i=t?.trim().toUpperCase().slice(0,2);return i&&/^(EN|FR|ES|DE|IT)$/.test(i)&&/-(?:EN|FR|ES|DE|IT)$/i.test(r)?r.replace(/-(?:EN|FR|ES|DE|IT)$/i,`-${i}`):r}let n=e.reference??"",o=n.split("_"),a=o.length>=6?o.slice(3).join("-"):n,s=e.set?.code??"";return s?`${s}-${a}`:a}function Ur(e,t="en"){let r=z(e.cardType?.name,t),n=(e.cardSubTypes??[]).map(o=>z(o.name,t)).filter(Boolean).join(", ");if(n)return`${r} - ${n}`;if(Re(e)==="HERO"&&r){let o=e.faction?.name?.trim()||so[mt(e)];if(o&&!r.toLowerCase().includes(o.toLowerCase())){let a=t.trim().toLowerCase().slice(0,2);return a==="en"?`${o} ${r}`:a==="de"?`${o}-${r}`:`${r} ${o}`}}return r}function Hr(e){if(e.artists?.length){let t=e.artists.map(r=>r.name||r.nickName||"").filter(Boolean);if(t.length)return t.join(" - ")}return typeof e.artist=="string"?e.artist:e.artist&&typeof e.artist=="object"?e.artist.name??e.artist.nickName??"":""}var Te=function(e,t){let o=e,a=Ye[t],s=null,i=0,c=null,l=[],u={},f=function(h,x){i=o*4+17,s=(function(m){let g=new Array(m);for(let p=0;p<m;p+=1){g[p]=new Array(m);for(let _=0;_<m;_+=1)g[p][_]=null}return g})(i),d(0,0),d(i-7,0),d(0,i-7),T(),b(),B(h,x),o>=7&&C(h),c==null&&(c=S(o,a,l)),L(c,x)},d=function(h,x){for(let m=-1;m<=7;m+=1)if(!(h+m<=-1||i<=h+m))for(let g=-1;g<=7;g+=1)x+g<=-1||i<=x+g||(0<=m&&m<=6&&(g==0||g==6)||0<=g&&g<=6&&(m==0||m==6)||2<=m&&m<=4&&2<=g&&g<=4?s[h+m][x+g]=!0:s[h+m][x+g]=!1)},w=function(){let h=0,x=0;for(let m=0;m<8;m+=1){f(!0,m);let g=de.getLostPoint(u);(m==0||h>g)&&(h=g,x=m)}return x},b=function(){for(let h=8;h<i-8;h+=1)s[h][6]==null&&(s[h][6]=h%2==0);for(let h=8;h<i-8;h+=1)s[6][h]==null&&(s[6][h]=h%2==0)},T=function(){let h=de.getPatternPosition(o);for(let x=0;x<h.length;x+=1)for(let m=0;m<h.length;m+=1){let g=h[x],p=h[m];if(s[g][p]==null)for(let _=-2;_<=2;_+=1)for(let R=-2;R<=2;R+=1)_==-2||_==2||R==-2||R==2||_==0&&R==0?s[g+_][p+R]=!0:s[g+_][p+R]=!1}},C=function(h){let x=de.getBCHTypeNumber(o);for(let m=0;m<18;m+=1){let g=!h&&(x>>m&1)==1;s[Math.floor(m/3)][m%3+i-8-3]=g}for(let m=0;m<18;m+=1){let g=!h&&(x>>m&1)==1;s[m%3+i-8-3][Math.floor(m/3)]=g}},B=function(h,x){let m=a<<3|x,g=de.getBCHTypeInfo(m);for(let p=0;p<15;p+=1){let _=!h&&(g>>p&1)==1;p<6?s[p][8]=_:p<8?s[p+1][8]=_:s[i-15+p][8]=_}for(let p=0;p<15;p+=1){let _=!h&&(g>>p&1)==1;p<8?s[8][i-p-1]=_:p<9?s[8][15-p-1+1]=_:s[8][15-p-1]=_}s[i-8][8]=!h},L=function(h,x){let m=-1,g=i-1,p=7,_=0,R=de.getMaskFunction(x);for(let M=i-1;M>0;M-=2)for(M==6&&(M-=1);;){for(let k=0;k<2;k+=1)if(s[g][M-k]==null){let N=!1;_<h.length&&(N=(h[_]>>>p&1)==1),R(g,M-k)&&(N=!N),s[g][M-k]=N,p-=1,p==-1&&(_+=1,p=7)}if(g+=m,g<0||i<=g){g-=m,m=-m;break}}},H=function(h,x){let m=0,g=0,p=0,_=new Array(x.length),R=new Array(x.length);for(let A=0;A<x.length;A+=1){let P=x[A].dataCount,Y=x[A].totalCount-P;g=Math.max(g,P),p=Math.max(p,Y),_[A]=new Array(P);for(let G=0;G<_[A].length;G+=1)_[A][G]=255&h.getBuffer()[G+m];m+=P;let he=de.getErrorCorrectPolynomial(Y),Me=Xe(_[A],he.getLength()-1).mod(he);R[A]=new Array(he.getLength()-1);for(let G=0;G<R[A].length;G+=1){let ye=G+Me.getLength()-R[A].length;R[A][G]=ye>=0?Me.getAt(ye):0}}let M=0;for(let A=0;A<x.length;A+=1)M+=x[A].totalCount;let k=new Array(M),N=0;for(let A=0;A<g;A+=1)for(let P=0;P<x.length;P+=1)A<_[P].length&&(k[N]=_[P][A],N+=1);for(let A=0;A<p;A+=1)for(let P=0;P<x.length;P+=1)A<R[P].length&&(k[N]=R[P][A],N+=1);return k},S=function(h,x,m){let g=Yr.getRSBlocks(h,x),p=Xr();for(let R=0;R<m.length;R+=1){let M=m[R];p.put(M.getMode(),4),p.put(M.getLength(),de.getLengthInBits(M.getMode(),h)),M.write(p)}let _=0;for(let R=0;R<g.length;R+=1)_+=g[R].dataCount;if(p.getLengthInBits()>_*8)throw"code length overflow. ("+p.getLengthInBits()+">"+_*8+")";for(p.getLengthInBits()+4<=_*8&&p.put(0,4);p.getLengthInBits()%8!=0;)p.putBit(!1);for(;!(p.getLengthInBits()>=_*8||(p.put(236,8),p.getLengthInBits()>=_*8));)p.put(17,8);return H(p,g)};u.addData=function(h,x){x=x||"Byte";let m=null;switch(x){case"Numeric":m=lo(h);break;case"Alphanumeric":m=fo(h);break;case"Byte":m=uo(h);break;case"Kanji":m=mo(h);break;default:throw"mode:"+x}l.push(m),c=null},u.isDark=function(h,x){if(h<0||i<=h||x<0||i<=x)throw h+","+x;return s[h][x]},u.getModuleCount=function(){return i},u.make=function(){if(o<1){let h=1;for(;h<40;h++){let x=Yr.getRSBlocks(h,a),m=Xr();for(let p=0;p<l.length;p++){let _=l[p];m.put(_.getMode(),4),m.put(_.getLength(),de.getLengthInBits(_.getMode(),h)),_.write(m)}let g=0;for(let p=0;p<x.length;p++)g+=x[p].dataCount;if(m.getLengthInBits()<=g*8)break}o=h}f(!1,w())},u.createTableTag=function(h,x){h=h||2,x=typeof x>"u"?h*4:x;let m="";m+='<table style="',m+=" border-width: 0px; border-style: none;",m+=" border-collapse: collapse;",m+=" padding: 0px; margin: "+x+"px;",m+='">',m+="<tbody>";for(let g=0;g<u.getModuleCount();g+=1){m+="<tr>";for(let p=0;p<u.getModuleCount();p+=1)m+='<td style="',m+=" border-width: 0px; border-style: none;",m+=" border-collapse: collapse;",m+=" padding: 0px; margin: 0px;",m+=" width: "+h+"px;",m+=" height: "+h+"px;",m+=" background-color: ",m+=u.isDark(g,p)?"#000000":"#ffffff",m+=";",m+='"/>';m+="</tr>"}return m+="</tbody>",m+="</table>",m},u.createSvgTag=function(h,x,m,g){let p={};typeof arguments[0]=="object"&&(p=arguments[0],h=p.cellSize,x=p.margin,m=p.alt,g=p.title),h=h||2,x=typeof x>"u"?h*4:x,m=typeof m=="string"?{text:m}:m||{},m.text=m.text||null,m.id=m.text?m.id||"qrcode-description":null,g=typeof g=="string"?{text:g}:g||{},g.text=g.text||null,g.id=g.text?g.id||"qrcode-title":null;let _=u.getModuleCount()*h+x*2,R,M,k,N,A="",P;for(P="l"+h+",0 0,"+h+" -"+h+",0 0,-"+h+"z ",A+='<svg version="1.1" xmlns="http://www.w3.org/2000/svg"',A+=p.scalable?"":' width="'+_+'px" height="'+_+'px"',A+=' viewBox="0 0 '+_+" "+_+'" ',A+=' preserveAspectRatio="xMinYMin meet"',A+=g.text||m.text?' role="img" aria-labelledby="'+j([g.id,m.id].join(" ").trim())+'"':"",A+=">",A+=g.text?'<title id="'+j(g.id)+'">'+j(g.text)+"</title>":"",A+=m.text?'<description id="'+j(m.id)+'">'+j(m.text)+"</description>":"",A+='<rect width="100%" height="100%" fill="white" cx="0" cy="0"/>',A+='<path d="',k=0;k<u.getModuleCount();k+=1)for(N=k*h+x,R=0;R<u.getModuleCount();R+=1)u.isDark(k,R)&&(M=R*h+x,A+="M"+M+","+N+P);return A+='" stroke="transparent" fill="black"/>',A+="</svg>",A},u.createDataURL=function(h,x){h=h||2,x=typeof x>"u"?h*4:x;let m=u.getModuleCount()*h+x*2,g=x,p=m-x;return xo(m,m,function(_,R){if(g<=_&&_<p&&g<=R&&R<p){let M=Math.floor((_-g)/h),k=Math.floor((R-g)/h);return u.isDark(k,M)?0:1}else return 1})},u.createImgTag=function(h,x,m){h=h||2,x=typeof x>"u"?h*4:x;let g=u.getModuleCount()*h+x*2,p="";return p+="<img",p+=' src="',p+=u.createDataURL(h,x),p+='"',p+=' width="',p+=g,p+='"',p+=' height="',p+=g,p+='"',m&&(p+=' alt="',p+=j(m),p+='"'),p+="/>",p};let j=function(h){let x="";for(let m=0;m<h.length;m+=1){let g=h.charAt(m);switch(g){case"<":x+="&lt;";break;case">":x+="&gt;";break;case"&":x+="&amp;";break;case'"':x+="&quot;";break;default:x+=g;break}}return x},Ce=function(h){h=typeof h>"u"?2:h;let m=u.getModuleCount()*1+h*2,g=h,p=m-h,_,R,M,k,N,A={"\u2588\u2588":"\u2588","\u2588 ":"\u2580"," \u2588":"\u2584","  ":" "},P={"\u2588\u2588":"\u2580","\u2588 ":"\u2580"," \u2588":" ","  ":" "},Y="";for(_=0;_<m;_+=2){for(M=Math.floor((_-g)/1),k=Math.floor((_+1-g)/1),R=0;R<m;R+=1)N="\u2588",g<=R&&R<p&&g<=_&&_<p&&u.isDark(M,Math.floor((R-g)/1))&&(N=" "),g<=R&&R<p&&g<=_+1&&_+1<p&&u.isDark(k,Math.floor((R-g)/1))?N+=" ":N+="\u2588",Y+=h<1&&_+1>=p?P[N]:A[N];Y+=`
`}return m%2&&h>0?Y.substring(0,Y.length-m-1)+Array(m+1).join("\u2580"):Y.substring(0,Y.length-1)};return u.createASCII=function(h,x){if(h=h||1,h<2)return Ce(x);h-=1,x=typeof x>"u"?h*2:x;let m=u.getModuleCount()*h+x*2,g=x,p=m-x,_,R,M,k,N=Array(h+1).join("\u2588\u2588"),A=Array(h+1).join("  "),P="",Y="";for(_=0;_<m;_+=1){for(M=Math.floor((_-g)/h),Y="",R=0;R<m;R+=1)k=1,g<=R&&R<p&&g<=_&&_<p&&u.isDark(M,Math.floor((R-g)/h))&&(k=0),Y+=k?N:A;for(M=0;M<h;M+=1)P+=Y+`
`}return P.substring(0,P.length-1)},u.renderTo2dContext=function(h,x){x=x||2;let m=u.getModuleCount();for(let g=0;g<m;g++)for(let p=0;p<m;p++)h.fillStyle=u.isDark(g,p)?"black":"white",h.fillRect(p*x,g*x,x,x)},u};Te.stringToBytes=function(e){let t=[];for(let r=0;r<e.length;r+=1){let n=e.charCodeAt(r);t.push(n&255)}return t};Te.createStringToBytes=function(e,t){let r=(function(){let o=po(e),a=function(){let c=o.read();if(c==-1)throw"eof";return c},s=0,i={};for(;;){let c=o.read();if(c==-1)break;let l=a(),u=a(),f=a(),d=String.fromCharCode(c<<8|l),w=u<<8|f;i[d]=w,s+=1}if(s!=t)throw s+" != "+t;return i})(),n=63;return function(o){let a=[];for(let s=0;s<o.length;s+=1){let i=o.charCodeAt(s);if(i<128)a.push(i);else{let c=r[o.charAt(s)];typeof c=="number"?(c&255)==c?a.push(c):(a.push(c>>>8),a.push(c&255)):a.push(n)}}return a}};var V={MODE_NUMBER:1,MODE_ALPHA_NUM:2,MODE_8BIT_BYTE:4,MODE_KANJI:8},Ye={L:1,M:0,Q:3,H:2},ue={PATTERN000:0,PATTERN001:1,PATTERN010:2,PATTERN011:3,PATTERN100:4,PATTERN101:5,PATTERN110:6,PATTERN111:7},de=(function(){let e=[[],[6,18],[6,22],[6,26],[6,30],[6,34],[6,22,38],[6,24,42],[6,26,46],[6,28,50],[6,30,54],[6,32,58],[6,34,62],[6,26,46,66],[6,26,48,70],[6,26,50,74],[6,30,54,78],[6,30,56,82],[6,30,58,86],[6,34,62,90],[6,28,50,72,94],[6,26,50,74,98],[6,30,54,78,102],[6,28,54,80,106],[6,32,58,84,110],[6,30,58,86,114],[6,34,62,90,118],[6,26,50,74,98,122],[6,30,54,78,102,126],[6,26,52,78,104,130],[6,30,56,82,108,134],[6,34,60,86,112,138],[6,30,58,86,114,142],[6,34,62,90,118,146],[6,30,54,78,102,126,150],[6,24,50,76,102,128,154],[6,28,54,80,106,132,158],[6,32,58,84,110,136,162],[6,26,54,82,110,138,166],[6,30,58,86,114,142,170]],t=1335,r=7973,n=21522,o={},a=function(s){let i=0;for(;s!=0;)i+=1,s>>>=1;return i};return o.getBCHTypeInfo=function(s){let i=s<<10;for(;a(i)-a(t)>=0;)i^=t<<a(i)-a(t);return(s<<10|i)^n},o.getBCHTypeNumber=function(s){let i=s<<12;for(;a(i)-a(r)>=0;)i^=r<<a(i)-a(r);return s<<12|i},o.getPatternPosition=function(s){return e[s-1]},o.getMaskFunction=function(s){switch(s){case ue.PATTERN000:return function(i,c){return(i+c)%2==0};case ue.PATTERN001:return function(i,c){return i%2==0};case ue.PATTERN010:return function(i,c){return c%3==0};case ue.PATTERN011:return function(i,c){return(i+c)%3==0};case ue.PATTERN100:return function(i,c){return(Math.floor(i/2)+Math.floor(c/3))%2==0};case ue.PATTERN101:return function(i,c){return i*c%2+i*c%3==0};case ue.PATTERN110:return function(i,c){return(i*c%2+i*c%3)%2==0};case ue.PATTERN111:return function(i,c){return(i*c%3+(i+c)%2)%2==0};default:throw"bad maskPattern:"+s}},o.getErrorCorrectPolynomial=function(s){let i=Xe([1],0);for(let c=0;c<s;c+=1)i=i.multiply(Xe([1,me.gexp(c)],0));return i},o.getLengthInBits=function(s,i){if(1<=i&&i<10)switch(s){case V.MODE_NUMBER:return 10;case V.MODE_ALPHA_NUM:return 9;case V.MODE_8BIT_BYTE:return 8;case V.MODE_KANJI:return 8;default:throw"mode:"+s}else if(i<27)switch(s){case V.MODE_NUMBER:return 12;case V.MODE_ALPHA_NUM:return 11;case V.MODE_8BIT_BYTE:return 16;case V.MODE_KANJI:return 10;default:throw"mode:"+s}else if(i<41)switch(s){case V.MODE_NUMBER:return 14;case V.MODE_ALPHA_NUM:return 13;case V.MODE_8BIT_BYTE:return 16;case V.MODE_KANJI:return 12;default:throw"mode:"+s}else throw"type:"+i},o.getLostPoint=function(s){let i=s.getModuleCount(),c=0;for(let f=0;f<i;f+=1)for(let d=0;d<i;d+=1){let w=0,b=s.isDark(f,d);for(let T=-1;T<=1;T+=1)if(!(f+T<0||i<=f+T))for(let C=-1;C<=1;C+=1)d+C<0||i<=d+C||T==0&&C==0||b==s.isDark(f+T,d+C)&&(w+=1);w>5&&(c+=3+w-5)}for(let f=0;f<i-1;f+=1)for(let d=0;d<i-1;d+=1){let w=0;s.isDark(f,d)&&(w+=1),s.isDark(f+1,d)&&(w+=1),s.isDark(f,d+1)&&(w+=1),s.isDark(f+1,d+1)&&(w+=1),(w==0||w==4)&&(c+=3)}for(let f=0;f<i;f+=1)for(let d=0;d<i-6;d+=1)s.isDark(f,d)&&!s.isDark(f,d+1)&&s.isDark(f,d+2)&&s.isDark(f,d+3)&&s.isDark(f,d+4)&&!s.isDark(f,d+5)&&s.isDark(f,d+6)&&(c+=40);for(let f=0;f<i;f+=1)for(let d=0;d<i-6;d+=1)s.isDark(d,f)&&!s.isDark(d+1,f)&&s.isDark(d+2,f)&&s.isDark(d+3,f)&&s.isDark(d+4,f)&&!s.isDark(d+5,f)&&s.isDark(d+6,f)&&(c+=40);let l=0;for(let f=0;f<i;f+=1)for(let d=0;d<i;d+=1)s.isDark(d,f)&&(l+=1);let u=Math.abs(100*l/i/i-50)/5;return c+=u*10,c},o})(),me=(function(){let e=new Array(256),t=new Array(256);for(let n=0;n<8;n+=1)e[n]=1<<n;for(let n=8;n<256;n+=1)e[n]=e[n-4]^e[n-5]^e[n-6]^e[n-8];for(let n=0;n<255;n+=1)t[e[n]]=n;let r={};return r.glog=function(n){if(n<1)throw"glog("+n+")";return t[n]},r.gexp=function(n){for(;n<0;)n+=255;for(;n>=256;)n-=255;return e[n]},r})(),Xe=function(e,t){if(typeof e.length>"u")throw e.length+"/"+t;let r=(function(){let o=0;for(;o<e.length&&e[o]==0;)o+=1;let a=new Array(e.length-o+t);for(let s=0;s<e.length-o;s+=1)a[s]=e[s+o];return a})(),n={};return n.getAt=function(o){return r[o]},n.getLength=function(){return r.length},n.multiply=function(o){let a=new Array(n.getLength()+o.getLength()-1);for(let s=0;s<n.getLength();s+=1)for(let i=0;i<o.getLength();i+=1)a[s+i]^=me.gexp(me.glog(n.getAt(s))+me.glog(o.getAt(i)));return Xe(a,0)},n.mod=function(o){if(n.getLength()-o.getLength()<0)return n;let a=me.glog(n.getAt(0))-me.glog(o.getAt(0)),s=new Array(n.getLength());for(let i=0;i<n.getLength();i+=1)s[i]=n.getAt(i);for(let i=0;i<o.getLength();i+=1)s[i]^=me.gexp(me.glog(o.getAt(i))+a);return Xe(s,0).mod(o)},n},Yr=(function(){let e=[[1,26,19],[1,26,16],[1,26,13],[1,26,9],[1,44,34],[1,44,28],[1,44,22],[1,44,16],[1,70,55],[1,70,44],[2,35,17],[2,35,13],[1,100,80],[2,50,32],[2,50,24],[4,25,9],[1,134,108],[2,67,43],[2,33,15,2,34,16],[2,33,11,2,34,12],[2,86,68],[4,43,27],[4,43,19],[4,43,15],[2,98,78],[4,49,31],[2,32,14,4,33,15],[4,39,13,1,40,14],[2,121,97],[2,60,38,2,61,39],[4,40,18,2,41,19],[4,40,14,2,41,15],[2,146,116],[3,58,36,2,59,37],[4,36,16,4,37,17],[4,36,12,4,37,13],[2,86,68,2,87,69],[4,69,43,1,70,44],[6,43,19,2,44,20],[6,43,15,2,44,16],[4,101,81],[1,80,50,4,81,51],[4,50,22,4,51,23],[3,36,12,8,37,13],[2,116,92,2,117,93],[6,58,36,2,59,37],[4,46,20,6,47,21],[7,42,14,4,43,15],[4,133,107],[8,59,37,1,60,38],[8,44,20,4,45,21],[12,33,11,4,34,12],[3,145,115,1,146,116],[4,64,40,5,65,41],[11,36,16,5,37,17],[11,36,12,5,37,13],[5,109,87,1,110,88],[5,65,41,5,66,42],[5,54,24,7,55,25],[11,36,12,7,37,13],[5,122,98,1,123,99],[7,73,45,3,74,46],[15,43,19,2,44,20],[3,45,15,13,46,16],[1,135,107,5,136,108],[10,74,46,1,75,47],[1,50,22,15,51,23],[2,42,14,17,43,15],[5,150,120,1,151,121],[9,69,43,4,70,44],[17,50,22,1,51,23],[2,42,14,19,43,15],[3,141,113,4,142,114],[3,70,44,11,71,45],[17,47,21,4,48,22],[9,39,13,16,40,14],[3,135,107,5,136,108],[3,67,41,13,68,42],[15,54,24,5,55,25],[15,43,15,10,44,16],[4,144,116,4,145,117],[17,68,42],[17,50,22,6,51,23],[19,46,16,6,47,17],[2,139,111,7,140,112],[17,74,46],[7,54,24,16,55,25],[34,37,13],[4,151,121,5,152,122],[4,75,47,14,76,48],[11,54,24,14,55,25],[16,45,15,14,46,16],[6,147,117,4,148,118],[6,73,45,14,74,46],[11,54,24,16,55,25],[30,46,16,2,47,17],[8,132,106,4,133,107],[8,75,47,13,76,48],[7,54,24,22,55,25],[22,45,15,13,46,16],[10,142,114,2,143,115],[19,74,46,4,75,47],[28,50,22,6,51,23],[33,46,16,4,47,17],[8,152,122,4,153,123],[22,73,45,3,74,46],[8,53,23,26,54,24],[12,45,15,28,46,16],[3,147,117,10,148,118],[3,73,45,23,74,46],[4,54,24,31,55,25],[11,45,15,31,46,16],[7,146,116,7,147,117],[21,73,45,7,74,46],[1,53,23,37,54,24],[19,45,15,26,46,16],[5,145,115,10,146,116],[19,75,47,10,76,48],[15,54,24,25,55,25],[23,45,15,25,46,16],[13,145,115,3,146,116],[2,74,46,29,75,47],[42,54,24,1,55,25],[23,45,15,28,46,16],[17,145,115],[10,74,46,23,75,47],[10,54,24,35,55,25],[19,45,15,35,46,16],[17,145,115,1,146,116],[14,74,46,21,75,47],[29,54,24,19,55,25],[11,45,15,46,46,16],[13,145,115,6,146,116],[14,74,46,23,75,47],[44,54,24,7,55,25],[59,46,16,1,47,17],[12,151,121,7,152,122],[12,75,47,26,76,48],[39,54,24,14,55,25],[22,45,15,41,46,16],[6,151,121,14,152,122],[6,75,47,34,76,48],[46,54,24,10,55,25],[2,45,15,64,46,16],[17,152,122,4,153,123],[29,74,46,14,75,47],[49,54,24,10,55,25],[24,45,15,46,46,16],[4,152,122,18,153,123],[13,74,46,32,75,47],[48,54,24,14,55,25],[42,45,15,32,46,16],[20,147,117,4,148,118],[40,75,47,7,76,48],[43,54,24,22,55,25],[10,45,15,67,46,16],[19,148,118,6,149,119],[18,75,47,31,76,48],[34,54,24,34,55,25],[20,45,15,61,46,16]],t=function(o,a){let s={};return s.totalCount=o,s.dataCount=a,s},r={},n=function(o,a){switch(a){case Ye.L:return e[(o-1)*4+0];case Ye.M:return e[(o-1)*4+1];case Ye.Q:return e[(o-1)*4+2];case Ye.H:return e[(o-1)*4+3];default:return}};return r.getRSBlocks=function(o,a){let s=n(o,a);if(typeof s>"u")throw"bad rs block @ typeNumber:"+o+"/errorCorrectionLevel:"+a;let i=s.length/3,c=[];for(let l=0;l<i;l+=1){let u=s[l*3+0],f=s[l*3+1],d=s[l*3+2];for(let w=0;w<u;w+=1)c.push(t(f,d))}return c},r})(),Xr=function(){let e=[],t=0,r={};return r.getBuffer=function(){return e},r.getAt=function(n){let o=Math.floor(n/8);return(e[o]>>>7-n%8&1)==1},r.put=function(n,o){for(let a=0;a<o;a+=1)r.putBit((n>>>o-a-1&1)==1)},r.getLengthInBits=function(){return t},r.putBit=function(n){let o=Math.floor(t/8);e.length<=o&&e.push(0),n&&(e[o]|=128>>>t%8),t+=1},r},lo=function(e){let t=V.MODE_NUMBER,r=e,n={};n.getMode=function(){return t},n.getLength=function(s){return r.length},n.write=function(s){let i=r,c=0;for(;c+2<i.length;)s.put(o(i.substring(c,c+3)),10),c+=3;c<i.length&&(i.length-c==1?s.put(o(i.substring(c,c+1)),4):i.length-c==2&&s.put(o(i.substring(c,c+2)),7))};let o=function(s){let i=0;for(let c=0;c<s.length;c+=1)i=i*10+a(s.charAt(c));return i},a=function(s){if("0"<=s&&s<="9")return s.charCodeAt(0)-48;throw"illegal char :"+s};return n},fo=function(e){let t=V.MODE_ALPHA_NUM,r=e,n={};n.getMode=function(){return t},n.getLength=function(a){return r.length},n.write=function(a){let s=r,i=0;for(;i+1<s.length;)a.put(o(s.charAt(i))*45+o(s.charAt(i+1)),11),i+=2;i<s.length&&a.put(o(s.charAt(i)),6)};let o=function(a){if("0"<=a&&a<="9")return a.charCodeAt(0)-48;if("A"<=a&&a<="Z")return a.charCodeAt(0)-65+10;switch(a){case" ":return 36;case"$":return 37;case"%":return 38;case"*":return 39;case"+":return 40;case"-":return 41;case".":return 42;case"/":return 43;case":":return 44;default:throw"illegal char :"+a}};return n},uo=function(e){let t=V.MODE_8BIT_BYTE,r=e,n=Te.stringToBytes(e),o={};return o.getMode=function(){return t},o.getLength=function(a){return n.length},o.write=function(a){for(let s=0;s<n.length;s+=1)a.put(n[s],8)},o},mo=function(e){let t=V.MODE_KANJI,r=e,n=Te.stringToBytes;(function(s,i){let c=n(s);if(c.length!=2||(c[0]<<8|c[1])!=i)throw"sjis not supported."})("\u53CB",38726);let o=n(e),a={};return a.getMode=function(){return t},a.getLength=function(s){return~~(o.length/2)},a.write=function(s){let i=o,c=0;for(;c+1<i.length;){let l=(255&i[c])<<8|255&i[c+1];if(33088<=l&&l<=40956)l-=33088;else if(57408<=l&&l<=60351)l-=49472;else throw"illegal char at "+(c+1)+"/"+l;l=(l>>>8&255)*192+(l&255),s.put(l,13),c+=2}if(c<i.length)throw"illegal char at "+(c+1)},a},qr=function(){let e=[],t={};return t.writeByte=function(r){e.push(r&255)},t.writeShort=function(r){t.writeByte(r),t.writeByte(r>>>8)},t.writeBytes=function(r,n,o){n=n||0,o=o||r.length;for(let a=0;a<o;a+=1)t.writeByte(r[a+n])},t.writeString=function(r){for(let n=0;n<r.length;n+=1)t.writeByte(r.charCodeAt(n))},t.toByteArray=function(){return e},t.toString=function(){let r="";r+="[";for(let n=0;n<e.length;n+=1)n>0&&(r+=","),r+=e[n];return r+="]",r},t},ho=function(){let e=0,t=0,r=0,n="",o={},a=function(i){n+=String.fromCharCode(s(i&63))},s=function(i){if(i<0)throw"n:"+i;if(i<26)return 65+i;if(i<52)return 97+(i-26);if(i<62)return 48+(i-52);if(i==62)return 43;if(i==63)return 47;throw"n:"+i};return o.writeByte=function(i){for(e=e<<8|i&255,t+=8,r+=1;t>=6;)a(e>>>t-6),t-=6},o.flush=function(){if(t>0&&(a(e<<6-t),e=0,t=0),r%3!=0){let i=3-r%3;for(let c=0;c<i;c+=1)n+="="}},o.toString=function(){return n},o},po=function(e){let t=e,r=0,n=0,o=0,a={};a.read=function(){for(;o<8;){if(r>=t.length){if(o==0)return-1;throw"unexpected end of file./"+o}let c=t.charAt(r);if(r+=1,c=="=")return o=0,-1;if(c.match(/^\s$/))continue;n=n<<6|s(c.charCodeAt(0)),o+=6}let i=n>>>o-8&255;return o-=8,i};let s=function(i){if(65<=i&&i<=90)return i-65;if(97<=i&&i<=122)return i-97+26;if(48<=i&&i<=57)return i-48+52;if(i==43)return 62;if(i==47)return 63;throw"c:"+i};return a},go=function(e,t){let r=e,n=t,o=new Array(e*t),a={};a.setPixel=function(l,u,f){o[u*r+l]=f},a.write=function(l){l.writeString("GIF87a"),l.writeShort(r),l.writeShort(n),l.writeByte(128),l.writeByte(0),l.writeByte(0),l.writeByte(0),l.writeByte(0),l.writeByte(0),l.writeByte(255),l.writeByte(255),l.writeByte(255),l.writeString(","),l.writeShort(0),l.writeShort(0),l.writeShort(r),l.writeShort(n),l.writeByte(0);let u=2,f=i(u);l.writeByte(u);let d=0;for(;f.length-d>255;)l.writeByte(255),l.writeBytes(f,d,255),d+=255;l.writeByte(f.length-d),l.writeBytes(f,d,f.length-d),l.writeByte(0),l.writeString(";")};let s=function(l){let u=l,f=0,d=0,w={};return w.write=function(b,T){if(b>>>T)throw"length over";for(;f+T>=8;)u.writeByte(255&(b<<f|d)),T-=8-f,b>>>=8-f,d=0,f=0;d=b<<f|d,f=f+T},w.flush=function(){f>0&&u.writeByte(d)},w},i=function(l){let u=1<<l,f=(1<<l)+1,d=l+1,w=c();for(let L=0;L<u;L+=1)w.add(String.fromCharCode(L));w.add(String.fromCharCode(u)),w.add(String.fromCharCode(f));let b=qr(),T=s(b);T.write(u,d);let C=0,B=String.fromCharCode(o[C]);for(C+=1;C<o.length;){let L=String.fromCharCode(o[C]);C+=1,w.contains(B+L)?B=B+L:(T.write(w.indexOf(B),d),w.size()<4095&&(w.size()==1<<d&&(d+=1),w.add(B+L)),B=L)}return T.write(w.indexOf(B),d),T.write(f,d),T.flush(),b.toByteArray()},c=function(){let l={},u=0,f={};return f.add=function(d){if(f.contains(d))throw"dup key:"+d;l[d]=u,u+=1},f.size=function(){return u},f.indexOf=function(d){return l[d]},f.contains=function(d){return typeof l[d]<"u"},f};return a},xo=function(e,t,r){let n=go(e,t);for(let i=0;i<t;i+=1)for(let c=0;c<e;c+=1)n.setPixel(c,i,r(c,i));let o=qr();n.write(o);let a=ho(),s=o.toByteArray();for(let i=0;i<s.length;i+=1)a.writeByte(s[i]);return a.flush(),"data:image/gif;base64,"+a},zr=Te,qa=Te.stringToBytes;var bo=[14,26,42,62,84,106,122,152,180,213];function wo(e){let t=bo.findIndex(r=>e.length+3<=r);return t===-1?10:t+1}var qe=new Map;function xt(e){let t=qe.get(e);if(t)return t;let r=zr(wo(e),"M");r.addData(e),r.make();let n=r.getModuleCount(),o="";for(let s=0;s<n;s++){let i=0;for(;i<n;){if(!r.isDark(s,i)){i++;continue}let c=i;for(;i<n&&r.isDark(s,i);)i++;o+=`M${c} ${s}h${i-c}v1H${c}z`}}let a={size:n,path:o};if(qe.size>400){let s=qe.keys().next().value;s!==void 0&&qe.delete(s)}return qe.set(e,a),a}var gt="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";function Co(e=10){let t=Math.max(0,e|0);if(t===0)return"";let r="";if(typeof crypto<"u"&&typeof crypto.getRandomValues=="function"){let n=new Uint32Array(t);crypto.getRandomValues(n);for(let o=0;o<t;o++)r+=gt[n[o]%gt.length]}else for(let n=0;n<t;n++)r+=gt[Math.floor(Math.random()*gt.length)];return r}function bt(e,t,r=!1){return!r||t.toUpperCase()==="UNIQUE"?e:`${e}-${Co(10)}`}var yo=.35,_o=/^#.+#$/,Gr=/\((?!\{[A-Za-z]\}\))[^)]*\)/g,Qr=/\[\[.*?\]\]|\[.*?\]|\{[A-Za-z0-9]\}|[^\s\[\]\{\}.,;:!?—•()]+|[.,;:!?—•()]+|\s+/g,Vt=/^\s*(\{[A-Za-z]\}|•|\[{1,2}(?:Completed|Accomplie|Completada|Vollbracht|Eseguita)\]{1,2})/i,Kr=/^[.,;:!?—]+$/,Eo=/^[.!?]+$/;function ze(e){return typeof e=="string"&&_o.test(e.trim())}function Ke(e){return e==null?"":String(e).trim().replace(/^#(.+)#$/,"$1")}function ae(e,t){if(e!=null&&e!==""){let r=Number(Ke(e));if(Number.isFinite(r))return Math.round(r)}return t!=null&&Number.isFinite(Number(t))?Math.round(Number(t)):null}function Zr(e,t){if(xe(e)!=="RARE")return{mainCost:!1,recallCost:!1,forest:!1,mountain:!1,ocean:!1};let r=(n,o,a)=>n?!0:!t||o===null?!1:o!==a;return{mainCost:r(ze(e.displayCosts?.main),ae(e.displayCosts?.main,e.mainCost),t?ae(t.displayCosts?.main,t.mainCost):null),recallCost:r(ze(e.displayCosts?.recall),ae(e.displayCosts?.recall,e.recallCost),t?ae(t.displayCosts?.recall,t.recallCost):null),forest:r(ze(e.displayPowers?.forest),ae(e.displayPowers?.forest,e.forestPower),t?ae(t.displayPowers?.forest,t.forestPower):null),mountain:r(ze(e.displayPowers?.mountain),ae(e.displayPowers?.mountain,e.mountainPower),t?ae(t.displayPowers?.mountain,t.mountainPower):null),ocean:r(ze(e.displayPowers?.ocean),ae(e.displayPowers?.ocean,e.oceanPower),t?ae(t.displayPowers?.ocean,t.oceanPower):null)}}function Vr(e){return e?.trim()?e.split(/  |\r?\n/).map(t=>t.trim()).filter(t=>t.length>0):[]}function Wt(e){return e.trim()?e.replace(Gr,"").trim():""}function Ro(e){let t=[],r=0;for(let n of e.matchAll(Gr)){let o=n.index??0;o>r&&t.push({isReminder:!1,text:e.slice(r,o)}),t.push({isReminder:!0,text:n[0]}),r=o+n[0].length}return r<e.length&&t.push({isReminder:!1,text:e.slice(r)}),t}function Jr(e){return/^\s+$/.test(e)}function en(e){return e.replace(/\u00a0/g," ").replace(/’/g,"'").toLowerCase()}function Wr(e){return e.trim().replace(/^\[+|\]+$/g,"").toUpperCase()}function jt(e){if(!e.trim())return[];let t=[];for(let r of e.matchAll(Qr))Jr(r[0])||t.push(en(r[0]));return t}function To(e,t){let r=new Array(t.length+1).fill(0);for(let n=0;n<e.length;n++){let o=0;for(let a=0;a<t.length;a++){let s=r[a+1];r[a+1]=e[n]===t[a]?o+1:Math.max(r[a+1],r[a]),o=s}}return r[t.length]}function jr(e){let t=0;for(;t<e.length&&/\s/.test(e[t]);)t++;let r=e.length;for(;r>t&&/\s/.test(e[r-1]);)r--;return t>=r?e:`${e.slice(0,t)}#${e.slice(t,r)}#${e.slice(r)}`}function Ao(e,t){if(!t.trim()||t.includes("#"))return t;let r=Ro(t);if(e===null)return r.map(C=>C.isReminder?C.text:jr(C.text)).join("");let n=jt(Wt(e)),o=[];for(let C=0;C<r.length;C++)if(!r[C].isReminder)for(let B of r[C].text.matchAll(Qr))o.push({segIndex:C,text:B[0],isSpace:Jr(B[0])});let a=[];for(let C=0;C<o.length;C++)o[C].isSpace||a.push(C);if(a.length===0)return t;if(n.length===0)return r.map(C=>C.isReminder?C.text:jr(C.text)).join("");let s=n.length,i=a.length,c=a.map(C=>en(o[C].text)),l=Array.from({length:s+1},()=>new Array(i+1).fill(0));for(let C=s-1;C>=0;C--)for(let B=i-1;B>=0;B--)l[C][B]=n[C]===c[B]?l[C+1][B+1]+1:Math.max(l[C+1][B],l[C][B+1]);let u=new Array(o.length).fill(!1),f=0,d=0;for(;f<s&&d<i;)n[f]===c[d]?(u[a[d]]=!0,f++,d++):l[f+1][d]>=l[f][d+1]?f++:d++;let w=new Array(o.length).fill(!1);for(let C of a)w[C]=!u[C];for(let C=1;C<a.length-1;C++){let B=a[C],L=a[C-1],H=a[C+1];if(!w[B]&&w[L]&&w[H]&&o[B].segIndex===o[L].segIndex&&o[B].segIndex===o[H].segIndex){let S=o[B].text;(S.length<=3||Kr.test(S))&&(w[B]=!0)}}if(a.length>1){let C=a[a.length-1],B=a[a.length-2];if(!w[C]&&w[B]&&o[C].segIndex===o[B].segIndex&&Eo.test(o[C].text)){let L=-1,H=!0;for(let S=0;S<a.length-1;S++)if(!w[a[S]]){if(S===0&&Vt.test(o[a[S]].text)){L=S;continue}if(S===1&&L===0&&Kr.test(o[a[S]].text))continue;H=!1;break}H&&(w[C]=!0)}}for(let C=1;C<o.length-1;C++)o[C].isSpace&&w[C-1]&&w[C+1]&&o[C].segIndex===o[C-1].segIndex&&o[C].segIndex===o[C+1].segIndex&&(w[C]=!0);let b=[],T=0;for(let C=0;C<r.length;C++){if(r[C].isReminder){b.push(r[C].text);continue}let B=!1;for(;T<o.length&&o[T].segIndex===C;)w[T]&&!B?(b.push("#"),B=!0):!w[T]&&B&&(b.push("#"),B=!1),b.push(o[T].text),T++;B&&b.push("#")}return b.join("")}function Gt(e,t){if(!t?.trim())return t??"";if(t.includes("#"))return t;let r=Vr(e),n=Vr(t);if(n.length===0)return t;let o=r.map(Wt),a=n.map(Wt),s=o.map(jt),i=a.map(jt),c=new Set,l=new Map;for(let f=0;f<i.length;f++)for(let d=0;d<s.length;d++)if(!c.has(d)&&i[f].length===s[d].length&&i[f].every((w,b)=>w===s[d][b])){l.set(f,d),c.add(d);break}let u=[];for(let f=0;f<i.length;f++)if(!l.has(f))for(let d=0;d<s.length;d++){if(c.has(d))continue;let w=s[d].length+i[f].length;if(w===0)continue;let b=2*To(s[d],i[f])/w;b>=yo&&u.push({ratio:b,ri:f,ci:d})}u.sort((f,d)=>d.ratio-f.ratio||f.ri-d.ri||f.ci-d.ci);for(let{ri:f,ci:d}of u)!l.has(f)&&!c.has(d)&&(l.set(f,d),c.add(d));for(let f=0;f<a.length;f++){if(l.has(f))continue;let d=Vt.exec(a[f]);if(!d)continue;let w=Wr(d[1]);for(let b=0;b<o.length;b++){if(c.has(b))continue;let T=Vt.exec(o[b]);if(T&&Wr(T[1])===w){l.set(f,b),c.add(b);break}}}return n.map((f,d)=>{let w=l.get(d);return Ao(w!==void 0?r[w]:null,f)}).join(`
`)}var tn="ac-card-renderer-styles",rn="ac-card-renderer-fonts",Bo="/assets/card-renderer",wt="http://www.w3.org/2000/svg",Fo="1.3983 -0.3983 0 0 0  0 1 0 0 0  0 -0.0429 1.0429 0 0  0 0 0 1 0",So=0;function Lo(e,t){let r=e.createElementNS(wt,"svg");r.setAttribute("class","ac-card-color-filter"),r.setAttribute("width","0"),r.setAttribute("height","0"),r.setAttribute("aria-hidden","true");let n=e.createElementNS(wt,"defs"),o=e.createElementNS(wt,"filter");o.setAttribute("id",t),o.setAttribute("color-interpolation-filters","linearRGB");let a=e.createElementNS(wt,"feColorMatrix");return a.setAttribute("type","matrix"),a.setAttribute("values",Fo),o.appendChild(a),n.appendChild(o),r.appendChild(n),r}function an(e){return(e&&e.trim()?e:Bo).replace(/\/+$/,"")}function Ve(e){return e.replace(/[&<>"']/g,t=>{switch(t){case"&":return"&amp;";case"<":return"&lt;";case">":return"&gt;";case'"':return"&quot;";default:return"&#39;"}})}function Q(e){return`${(e/U*100).toFixed(3)}cqw`}function yt(e){let t=Number.isFinite(e?.zoom)?Math.min(300,Math.max(100,Number(e.zoom))):fe.zoom,r=Number.isFinite(e?.x)?Math.min(100,Math.max(0,Number(e.x))):fe.x,n=Number.isFinite(e?.y)?Math.min(100,Math.max(0,Number(e.y))):fe.y,o=!!e?.flipX;return{zoom:t,x:r,y:n,flipX:o}}function We(e){let t=an(e);return`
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
`}var be=`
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
`;function _t(e,t){let r=e??(typeof document<"u"?document:void 0);if(!r?.head)return;let n=r.getElementById(tn);if(n)n.textContent!==be&&(n.textContent=be);else{let s=r.createElement("style");s.id=tn,s.textContent=be,r.head.appendChild(s)}let o=We(t),a=r.getElementById(rn);if(a)a.textContent!==o&&(a.textContent=o);else{let s=r.createElement("style");s.id=rn,s.textContent=o,r.head.appendChild(s)}}async function sn(e){_t(void 0,e),!(typeof document>"u"||!("fonts"in document)||typeof document.fonts?.load!="function")&&await Promise.allSettled([document.fonts.load("400 24px HapticPro"),document.fonts.load("800 24px HapticPro"),document.fonts.load("italic 400 24px HapticPro"),document.fonts.load("24px alteredicons"),document.fonts.load("24px NotoSansSymbols-circled")])}function cn(e){return e?typeof e=="string"?{url:e,revoke:!1}:typeof URL<"u"&&typeof URL.createObjectURL=="function"?{url:URL.createObjectURL(e),revoke:!0}:null:null}function Mo(e,t,r){let n=0,o=null,a=!1,s=l=>{a||(a=!0,e.classList.remove("is-loading"),l===null?e.classList.add("is-broken"):e.classList.remove("is-broken"),r?.(l))},i=l=>{if(!a){if(l!==null&&e.naturalWidth>0&&typeof e.decode=="function"){e.decode().catch(()=>{}).finally(()=>s(l));return}s(l)}},c=()=>{if(n>=t.length){i(null);return}let l=t[n++];if(!l){c();return}o=l,e.src=l,e.complete&&e.naturalWidth>0&&i(o)};e.addEventListener("load",()=>i(o),{once:!0}),e.addEventListener("error",()=>{n<t.length?c():i(null)}),c()}function ko(e){let{size:t,path:r}=xt(e);return`<svg viewBox="0 0 ${t} ${t}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" aria-label="${Ve(e)}"><rect width="${t}" height="${t}" fill="#ffffff"/><path d="${r}" fill="#000000"/></svg>`}function No(e,t){let r=e.displayPowers?.[t];if(r!=null&&r!==""){let o=Number(Ke(r));if(Number.isFinite(o))return Math.max(0,Math.round(o))}let n=t==="forest"?e.forestPower:t==="mountain"?e.mountainPower:e.oceanPower;return Number.isFinite(n)?Math.max(0,Math.round(Number(n))):0}var nn={en:{forest:"Forest",mountain:"Mountain",ocean:"Ocean"},fr:{forest:"For\xEAt",mountain:"Montagne",ocean:"Oc\xE9an"},es:{forest:"Bosque",mountain:"Monta\xF1a",ocean:"Oc\xE9ano"},de:{forest:"Wald",mountain:"Gebirge",ocean:"Ozean"},it:{forest:"Foresta",mountain:"Montagna",ocean:"Oceano"}},on={en:{main:"Hand cost",recall:"Reserve cost"},fr:{main:"Co\xFBt de main",recall:"Co\xFBt de r\xE9serve"},es:{main:"Coste de mano",recall:"Coste de reserva"},de:{main:"Handkosten",recall:"Reservekosten"},it:{main:"Costo di mano",recall:"Costo di riserva"}};function Po(e){let t=(e.cardType?.reference??"").trim().toUpperCase();return t==="TOKEN_MANA"?!1:e.forestPower!=null||e.mountainPower!=null||e.oceanPower!=null||e.displayPowers?.forest!=null||e.displayPowers?.mountain!=null||e.displayPowers?.ocean!=null?!0:t==="TOKEN"?!1:e.mainCost!=null||e.recallCost!=null}function $o(e,t=!1){let r=e.length;return t?r>=32?30:r>=24?35:40:r>=34?26:r>=26?30:34}function Io(e){let t=e.length;return t>=42?21:t>=36?23:t>=31?25:28}var Qt=78.2,Ct=.48;function Zt(e,t,r,n,o=""){let a=Math.max(12,Math.floor(n/100*U/(t*Ct))),s=Math.max(10,Math.floor(.64*U/(t*Ct))),i=t*1.2/K*100,c=t*.22/K*100,l=r;if(e.forEach((u,f)=>{let d=u.reduce((b,T)=>b+(T.kind==="text"?T.text.length:2),0),w=Math.max(1,d);for(;w>0;){let b=l+i<=Qt?a:s;w-=b,l+=i}f<e.length-1&&(l+=c)}),o){let u=t*.92,f=u*1.18/K*100,d=Math.max(12,Math.floor(n/100*U/(u*Ct))),w=Math.max(10,Math.floor(.64*U/(u*Ct)));e.length>0&&(l+=t*.85/K*100);let b=o.length;for(;b>0;){let T=l+f<=Qt?d:w;b-=T,l+=f}}return l-r}function vo(e,t,r,n,o,a=""){let s=Math.max(0,n-r),i=Zt(e,t,r,o,a);if(i>=s)return 0;let c=r+(s-i)/2,l=Zt(e,t,c,o,a);return Math.max(0,Math.min(s-l,(s-l)/2))*(K/U)}function Oo(e){let t=e.length;return t>=105?18:t>=75?20:22}function Do(e){let t=e.length;return t>=60?16:t>=50?18:20}function Uo(e,t,r){let n=cn(t.setLogoSource);if(n)return{sources:[n.url],isCustom:!0,revokeUrl:n.revoke?n.url:void 0};let o=Cr(e.set,{cdnUrl:t.cdnUrl,communityCdnUrl:t.communityCdnUrl}),a=(e.set?.reference??_e(e.reference??"")).toUpperCase(),s=[];return o&&s.push(o),a&&Mr.has(a)&&s.push(`${r}/logos/${a}.svg`),s.push(`${r}/logos/Altered-Swirl.svg`),{sources:s,isCustom:!!o}}function we(e,t={},r){let n=r??document,o=an(t.assetsBaseUrl);_t(n,o);let a=oe(t.locale??e.forge?.lang),s=mt(e),i=xe(e),c=Zr(e,t.commonCard),l=Ue(e,a),u=He[l],f=ht(l),d=yt(t.bgTransform??e.artConfig??e.forge?.bgTransform),w=(e.set?.reference??_e(e.reference??"")).toUpperCase(),b=n.createElement("span");b.className="ac-card-face",u.blackBleed&&b.classList.add("is-black-bleed"),i==="UNIQUE"&&b.classList.add("is-unique"),s==="BR"&&b.classList.add("is-bravos"),u.category==="hero"&&b.classList.add("is-hero"),(u.category==="landpermanent"||u.category==="exppermanent"||u.category==="feat"||l==="tok_perm"||l==="tok_ne_perm")&&b.classList.add("is-permanent"),b.dataset.reference=e.reference??"",b.dataset.frameType=l,b.dataset.locale=a;let T=[],C=[],B=(y,E,F)=>{C.push(new Promise(I=>{Mo(y,E,O=>{F?.(O),I()})}))},L=n.createElement("span");L.className="ac-card-art-stage";let H=n.createElement("span");H.className="ac-card-art-pan";let S=n.createElement("img");S.className="ac-card-art-img is-loading",S.alt=z(e.name,a),S.crossOrigin="anonymous",S.decoding="async",t.eager&&S.setAttribute("fetchpriority","high");let j=d,Ce=!1,h=y=>{H.style.transformOrigin=`${y.x}% ${y.y}%`,H.style.transform=`scale(${y.zoom/100})`,S.style.objectPosition=`${y.flipX?100-y.x:y.x}% ${y.y}%`,S.style.transform=y.flipX?"scaleX(-1)":"none"},x=y=>{j=yt(y),h(Ce?fe:j)};x(d);let m=`${o}/img/ALT_OFFICIAL_CARDBACK.png`,g=cn(t.illustrationSource),p;g?(g.revoke&&T.push(g.url),p=g.url===m?[g.url]:[g.url,m]):(p=ut(e,f,{cdnUrl:t.cdnUrl,communityCdnUrl:t.communityCdnUrl,locale:a}),p.includes(m)||p.push(m));let _=null,R=null,M=y=>{y?(_||(R=`ac-cr-adobe-${++So}`,_=Lo(n,R),b.insertBefore(_,b.firstChild)),S.style.filter=`url(#${R})`,b.dataset.artColorFix="adobe-rgb"):(S.style.filter="",delete b.dataset.artColorFix,_&&(_.remove(),_=null,R=null))};B(S,p,y=>{let E=y===null||y===m;Ce=E,b.dataset.artStatus=E?"fallback":"loaded",b.classList.toggle("is-art-fallback",E),M(!E&&Ie(y)),h(E?fe:j),t.onArtStatus?.(E?"fallback":"loaded")}),H.appendChild(S),L.appendChild(H),b.appendChild(L);let k=u.showBiomes&&Po(e),N=k?pt.map(y=>No(e,y.key)):[];if(k){let y=vr(N),E=n.createElement("span");E.className="ac-card-biome-badges",pt.forEach((F,I)=>{let O=y[I],D=n.createElement("img");D.className=`ac-card-biome-badge ac-card-biome-badge--${F.row}`,D.alt="",D.crossOrigin="anonymous",B(D,[`${o}/biomes/ALT_COMPONENT_${F.file}_${Or[O]}.svg`]),E.appendChild(D)}),b.appendChild(E)}let A=n.createElement("img");A.className="ac-card-frame-img",A.alt="",A.crossOrigin="anonymous",A.decoding="sync";let P=`${o}/${Ir(s,l)}`;if(B(A,[P]),b.appendChild(A),u.exaltedSpellPanel){let y=n.createElement("span");y.className="ac-card-exalted-panel";let E=Math.max(52,u.boxTop-.8);if(y.style.top=`${E.toFixed(2)}%`,u.hasEchoBox){let I=n.createElement("span");I.className="ac-card-exalted-echo-bar";let O=Math.max(1,93.9-E);I.style.height=`${((93.9-82)/O*100).toFixed(2)}%`,y.appendChild(I)}b.appendChild(y);let F=n.createElement("span");F.className="ac-card-exalted-qr-box",b.appendChild(F)}let Y=on[a]??on.en,he=e.mainCost!==void 0&&e.mainCost!==null?String(e.mainCost):Ke(e.displayCosts?.main);if(u.showMainCost&&he!==""){let y=n.createElement("span");y.className=c.mainCost?"ac-card-cost ac-card-cost--main is-rare-diff":"ac-card-cost ac-card-cost--main",y.setAttribute("aria-label",`${Y.main} ${he}`),y.textContent=he,b.appendChild(y)}let Ze=e.recallCost!==void 0&&e.recallCost!==null?String(e.recallCost):Ke(e.displayCosts?.recall);if(u.showRecallCost&&Ze!==""){let y=n.createElement("span");y.className=c.recallCost?"ac-card-cost ac-card-cost--recall is-rare-diff":"ac-card-cost ac-card-cost--recall",y.setAttribute("aria-label",`${Y.recall} ${Ze}`),y.textContent=Ze,b.appendChild(y)}let Me=z(e.name,a),G=n.createElement("span");G.className="ac-card-title",G.style.top=`${u.cardNameY}%`,G.style.fontSize=Q($o(Me,u.category==="hero")),G.textContent=Me,b.appendChild(G);let ye=Ur(e,a);if(ye){let y=n.createElement("span");y.className="ac-card-type",y.style.top=`calc(${u.cardTypeY}% + 0.04em)`,y.style.fontSize=Q(Io(ye)),y.textContent=ye,b.appendChild(y)}if(k){let y=nn[a]??nn.en,E=n.createElement("span");E.className="ac-card-biomes",E.setAttribute("role","list"),pt.forEach((F,I)=>{let O=n.createElement("span");O.className=c[F.key]?`ac-card-biome-row ac-card-biome-row--${F.row} is-rare-diff`:`ac-card-biome-row ac-card-biome-row--${F.row}`,O.setAttribute("role","listitem"),O.setAttribute("aria-label",`${y[F.key]} ${N[I]}`),O.textContent=String(N[I]),E.appendChild(O)}),b.appendChild(E)}if(u.showHeroStats){let y=n.createElement("span");y.className="ac-card-hero-stats";let E=e.reserve,F=typeof E=="number"&&Number.isFinite(E)&&E>0?Math.min(8,Math.round(E)):2,I=e.permanent,O=Lr.test(e.reference??"")?3:2,D=typeof I=="number"&&Number.isFinite(I)&&I>0?Math.min(8,Math.round(I)):O,X=Nr(a),q=n.createElement("span");q.className="ac-card-hero-slot-group ac-card-hero-slot-group--reserve",q.innerHTML=`<span class="ac-card-hero-slot-label">${Ve(X.reserve)}</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(F)}</span>`;let te=n.createElement("span");te.className="ac-card-hero-slot-group ac-card-hero-slot-group--landmarks",te.innerHTML=`<span class="ac-card-hero-slot-label">${Ve(X.landmarks)}</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(D)}</span>`,y.appendChild(q),y.appendChild(te),b.appendChild(y)}if(u.permanentTextY!=null&&u.permanentReminderKind){let y=kr(u.permanentReminderKind,a),E=n.createElement("span");E.className="ac-card-perm-reminder",E.style.top=`${u.permanentTextY}%`,E.style.color=u.permanentTextColor??"#000000",E.style.fontSize=Q(Oo(y)),E.textContent=y,b.appendChild(E)}let ke=z(e.mainEffect,a),Ne=De(e.echoEffect,a),Lt=t.commonCard?z(t.commonCard.mainEffect,a):"",Mt=t.commonCard?De(t.commonCard.echoEffect,a):"";if(u.category==="feat"){if(!Ne.trim()){let y=Oe(ke);y.completed&&(ke=y.main,Ne=y.completed)}if(t.commonCard&&!Mt.trim()){let y=Oe(Lt);y.completed&&(Lt=y.main,Mt=y.completed)}}i==="RARE"&&t.commonCard&&(ke=Gt(Lt,ke),Ne=Gt(Mt,Ne));let J=Ee(ke),Je=Ee(Ne),et=z(e.flavorText,a).trim(),kt=et.length>0&&u.category!=="hero"&&u.category!=="token",$=null,v=null,ie=0,tt=!1;if(J.length>0||kt){let y=zt(J);ie=J.length>0?Er(y,J.length,u.maxEffectPx??31,!!u.compactNarrow):Math.min(u.maxEffectPx??31,28);let E=u.effectsX===7?86:85,F=u.effectsX===7?65.5:64.5,I=u.compactNarrow&&!u.hasEchoBox?F:E;tt=u.hasEchoBox||!!u.compactNarrow,$=n.createElement("span");let O=u.effectsColor.trim().toUpperCase()==="#FFFFFF";$.className=["ac-card-effects",tt&&"is-flex",O&&"is-dark-box"].filter(Boolean).join(" "),$.style.left=`${u.effectsX}%`,$.style.width=`${I}%`,$.style.top=`${u.boxTop}%`,$.style.bottom=`${(100-u.boxBottom).toFixed(2)}%`,$.style.color=u.effectsColor,$.style.fontSize=Q(ie);let D=Math.max(0,u.boxBottom-u.boxTop),X=kt&&(J.length===0||Zt(J,ie,u.boxTop,I,et)<=D-1.5),q=kt?`<span class="ac-card-flavor${X?"":" is-hidden"}">${J.length>0?'<span class="ac-card-flavor-rule" aria-hidden="true"></span>':""}<span class="ac-card-flavor-text">${Ve(et)}</span></span>`:"";if(tt)$.innerHTML=dt(J)+q;else{let te=Math.max(0,Qt-u.boxTop)*(K/U),lt=te>0?`${te.toFixed(2)}cqw`:"0",se=vo(J,ie,u.boxTop,u.boxBottom,E,X?et:""),ge=`<span class="ac-card-qr-spacer-top" style="height:${lt}"></span><span class="ac-card-qr-spacer"></span><span class="ac-card-vpad" style="height:${se.toFixed(3)}cqw"></span>`;$.innerHTML=ge+dt(J)+q}v=$.querySelector(".ac-card-flavor"),b.appendChild($)}let ne=null,rt=0;u.hasEchoBox&&Je.length>0&&(rt=Rr(zt(Je),Je.length),ne=n.createElement("span"),ne.className="ac-card-echo",ne.style.fontSize=Q(rt),ne.innerHTML=`<span class="ac-card-echo-inner">${dt(Je)}</span>`,b.appendChild(ne));let In=bt(e.reference??"",i,t.qrNonce??!1),Nt=n.createElement("span");Nt.className="ac-card-qr",Nt.innerHTML=ko(In),b.appendChild(Nt);let nt=n.createElement("span");nt.className="ac-card-qr-logo",nt.setAttribute("aria-hidden","true");let ot=n.createElement("img");if(ot.alt="",ot.crossOrigin="anonymous",B(ot,[`${o}/logos/Altered-Swirl.svg`]),nt.appendChild(ot),b.appendChild(nt),!(u.bakedFugueLogo&&w==="FUGUE"&&!t.setLogoSource&&!e.set?.hasLogo)){let y=Uo(e,t,o);y.revokeUrl&&T.push(y.revokeUrl);let E=n.createElement("img");E.className="ac-card-set-logo"+(y.isCustom?" is-custom":""),E.alt=e.set?.reference??_e(e.reference??""),E.crossOrigin="anonymous",B(E,y.sources),b.appendChild(E)}let Pt=Dr(e,a),at=Hr(e),st=t.footerCredit??"Altered Fan Content",vn=at?`${Pt} \xB7  X ${at} \xB7 ${st}`:`${Pt} \xB7 ${st}`,ce=n.createElement("span");ce.className="ac-card-foot",ce.style.fontSize=Q(Do(vn));let $t=n.createElement("span");if($t.className="ac-card-collector",$t.textContent=Pt,ce.appendChild($t),at){ce.appendChild(n.createTextNode(" \xB7  "));let y=n.createElement("span");y.className="ac-card-artist",y.innerHTML=`<span class="ac-card-pen" aria-hidden="true">${_r}</span> ${Ve(at)}`,ce.appendChild(y)}if(st){ce.appendChild(n.createTextNode(" \xB7 "));let y=n.createElement("span");y.className="ac-card-credit",y.textContent=st,ce.appendChild(y)}b.appendChild(ce);let It=!1,vt=!1,pe=0,it=()=>{if(It||vt)return;let y=b.clientWidth;if(y){vt=!0;try{if($&&ie>0){let E=$.clientHeight;if(E>0){let F=ie;$.style.fontSize=Q(F);let I=Math.max(1,.6/100*y),O=Math.max(2,1.1/100*y);if(tt){for(v&&v.classList.add("is-hidden");F>13&&$.scrollHeight>E+1;)F-=1,$.style.fontSize=Q(F);if(v&&(J.length===0||F===ie)){v.classList.remove("is-hidden");let X=Array.from($.querySelectorAll(".ac-card-line"))[0]??v,q=Math.max(0,v.offsetTop+v.offsetHeight-X.offsetTop);if($.scrollHeight>E+1||q>0&&q>E-O)if(J.length===0)for(;F>14&&($.scrollHeight>E+1||v.offsetHeight>E-I);)F-=1,$.style.fontSize=Q(F);else v.classList.add("is-hidden")}}else{let D=$.querySelector(".ac-card-vpad"),X=Array.from($.querySelectorAll(".ac-card-line"));if(D&&(X.length>0||v)){let q=se=>{let ge=X[0]??(se?v:null),le=se&&v?v:X[X.length-1];return!ge||!le?0:Math.max(0,le.offsetTop+le.offsetHeight-ge.offsetTop)};if(v&&v.classList.add("is-hidden"),D.style.height="0px",X.length>0)for(;F>13&&q(!1)>E-I;)F-=1,$.style.fontSize=Q(F);let te=!1;if(v&&(X.length===0||F===ie))if(v.classList.remove("is-hidden"),X.length===0){for(;F>14&&q(!0)>E-I;)F-=1,$.style.fontSize=Q(F);te=!0}else q(!0)<=E-O?te=!0:v.classList.add("is-hidden");let lt=se=>{let ge=.0015*y;D.style.height="0px";let le=q(se),ee=Math.max(0,Math.min(E-le,(E-le)/2+ge));for(let mr=0;mr<5;mr++){D.style.height=`${ee.toFixed(1)}px`;let Pe=q(se),ft=Math.max(0,Math.min(E-Pe,(E-Pe)/2+ge));if(Math.abs(ft-ee)<.8){ee=ft;break}Pe>E?ee=Math.max(0,ee/2):Math.abs(Pe-le)<1?ee=ft:ee=(ee+ft)/2,le=Pe}D.style.height=`${ee.toFixed(1)}px`;let Dt=q(se);return se&&X.length>0&&Dt>E-I?!1:(ee+Dt>E&&(ee=Math.max(0,E-Dt)),D.style.height=`${(ee/y*100).toFixed(3)}cqw`,!0)};!lt(te)&&v&&(v.classList.add("is-hidden"),lt(!1))}}}}if(ne&&rt>0){let E=ne.clientHeight;if(E>0){let F=rt;for(ne.style.fontSize=Q(F);F>10&&ne.scrollHeight>E+1;)F-=1,ne.style.fontSize=Q(F)}}}finally{vt=!1}}},Ot=()=>{It||(typeof requestAnimationFrame=="function"?(pe&&cancelAnimationFrame(pe),pe=requestAnimationFrame(()=>{pe=0,it()})):it())},ct;typeof ResizeObserver<"u"&&(ct=new ResizeObserver(()=>Ot()),ct.observe(b)),"fonts"in n&&n.fonts?.ready&&n.fonts.ready.then(()=>Ot()),Ot();let On=Promise.allSettled(C).then(()=>{it(),b.dataset.ready="true",t.onReady?.()});return{element:b,ready:On,updateBgTransform:x,relayout:it,cleanup:()=>{It=!0,pe&&typeof cancelAnimationFrame=="function"&&(cancelAnimationFrame(pe),pe=0),ct?.disconnect(),ct=void 0;for(let y of T)try{URL.revokeObjectURL(y)}catch{}}}}function ln(e,t){if(e.match(/^[a-z]+:\/\//i))return e;if(e.match(/^\/\//))return window.location.protocol+e;if(e.match(/^[a-z]+:/i))return e;let r=document.implementation.createHTMLDocument(),n=r.createElement("base"),o=r.createElement("a");return r.head.appendChild(n),r.body.appendChild(o),t&&(n.href=t),o.href=e,o.href}var fn=(()=>{let e=0,t=()=>`0000${(Math.random()*36**4<<0).toString(36)}`.slice(-4);return()=>(e+=1,`u${t()}${e}`)})();function re(e){let t=[];for(let r=0,n=e.length;r<n;r++)t.push(e[r]);return t}var Ae=null;function Rt(e={}){return Ae||(e.includeStyleProperties?(Ae=e.includeStyleProperties,Ae):(Ae=re(window.getComputedStyle(document.documentElement)),Ae))}function Et(e,t){let n=(e.ownerDocument.defaultView||window).getComputedStyle(e).getPropertyValue(t);return n?parseFloat(n.replace("px","")):0}function Ho(e){let t=Et(e,"border-left-width"),r=Et(e,"border-right-width");return e.clientWidth+t+r}function Yo(e){let t=Et(e,"border-top-width"),r=Et(e,"border-bottom-width");return e.clientHeight+t+r}function Jt(e,t={}){let r=t.width||Ho(e),n=t.height||Yo(e);return{width:r,height:n}}function un(){let e,t;try{t=process}catch{}let r=t&&t.env?t.env.devicePixelRatio:null;return r&&(e=parseInt(r,10),Number.isNaN(e)&&(e=1)),e||window.devicePixelRatio||1}var Z=16384;function dn(e){(e.width>Z||e.height>Z)&&(e.width>Z&&e.height>Z?e.width>e.height?(e.height*=Z/e.width,e.width=Z):(e.width*=Z/e.height,e.height=Z):e.width>Z?(e.height*=Z/e.width,e.width=Z):(e.width*=Z/e.height,e.height=Z))}function Be(e){return new Promise((t,r)=>{let n=new Image;n.onload=()=>{n.decode().then(()=>{requestAnimationFrame(()=>t(n))})},n.onerror=r,n.crossOrigin="anonymous",n.decoding="async",n.src=e})}async function Xo(e){return Promise.resolve().then(()=>new XMLSerializer().serializeToString(e)).then(encodeURIComponent).then(t=>`data:image/svg+xml;charset=utf-8,${t}`)}async function mn(e,t,r){let n="http://www.w3.org/2000/svg",o=document.createElementNS(n,"svg"),a=document.createElementNS(n,"foreignObject");return o.setAttribute("width",`${t}`),o.setAttribute("height",`${r}`),o.setAttribute("viewBox",`0 0 ${t} ${r}`),a.setAttribute("width","100%"),a.setAttribute("height","100%"),a.setAttribute("x","0"),a.setAttribute("y","0"),a.setAttribute("externalResourcesRequired","true"),o.appendChild(a),a.appendChild(e),Xo(o)}var W=(e,t)=>{if(e instanceof t)return!0;let r=Object.getPrototypeOf(e);return r===null?!1:r.constructor.name===t.name||W(r,t)};function qo(e){let t=e.getPropertyValue("content");return`${e.cssText} content: '${t.replace(/'|"/g,"")}';`}function zo(e,t){return Rt(t).map(r=>{let n=e.getPropertyValue(r),o=e.getPropertyPriority(r);return`${r}: ${n}${o?" !important":""};`}).join(" ")}function Ko(e,t,r,n){let o=`.${e}:${t}`,a=r.cssText?qo(r):zo(r,n);return document.createTextNode(`${o}{${a}}`)}function hn(e,t,r,n){let o=window.getComputedStyle(e,r),a=o.getPropertyValue("content");if(a===""||a==="none")return;let s=fn();try{t.className=`${t.className} ${s}`}catch{return}let i=document.createElement("style");i.appendChild(Ko(s,r,o,n)),t.appendChild(i)}function pn(e,t,r){hn(e,t,":before",r),hn(e,t,":after",r)}var gn="application/font-woff",xn="image/jpeg",Vo={woff:gn,woff2:gn,ttf:"application/font-truetype",eot:"application/vnd.ms-fontobject",png:"image/png",jpg:xn,jpeg:xn,gif:"image/gif",tiff:"image/tiff",svg:"image/svg+xml",webp:"image/webp"};function Wo(e){let t=/\.([^./]*?)$/g.exec(e);return t?t[1]:""}function Fe(e){let t=Wo(e).toLowerCase();return Vo[t]||""}function jo(e){return e.split(/,/)[1]}function je(e){return e.search(/^(data:)/)!==-1}function tr(e,t){return`data:${t};base64,${e}`}async function rr(e,t,r){let n=await fetch(e,t);if(n.status===404)throw new Error(`Resource "${n.url}" not found`);let o=await n.blob();return new Promise((a,s)=>{let i=new FileReader;i.onerror=s,i.onloadend=()=>{try{a(r({res:n,result:i.result}))}catch(c){s(c)}},i.readAsDataURL(o)})}var er={};function Go(e,t,r){let n=e.replace(/\?.*/,"");return r&&(n=e),/ttf|otf|eot|woff2?/i.test(n)&&(n=n.replace(/.*\//,"")),t?`[${t}]${n}`:n}async function Se(e,t,r){let n=Go(e,t,r.includeQueryParams);if(er[n]!=null)return er[n];r.cacheBust&&(e+=(/\?/.test(e)?"&":"?")+new Date().getTime());let o;try{let a=await rr(e,r.fetchRequestInit,({res:s,result:i})=>(t||(t=s.headers.get("Content-Type")||""),jo(i)));o=tr(a,t)}catch(a){o=r.imagePlaceholder||"";let s=`Failed to fetch resource: ${e}`;a&&(s=typeof a=="string"?a:a.message),s&&console.warn(s)}return er[n]=o,o}async function Qo(e){let t=e.toDataURL();return t==="data:,"?e.cloneNode(!1):Be(t)}async function Zo(e,t){if(e.currentSrc){let a=document.createElement("canvas"),s=a.getContext("2d");a.width=e.clientWidth,a.height=e.clientHeight,s?.drawImage(e,0,0,a.width,a.height);let i=a.toDataURL();return Be(i)}let r=e.poster,n=Fe(r),o=await Se(r,n,t);return Be(o)}async function Jo(e,t){var r;try{if(!((r=e?.contentDocument)===null||r===void 0)&&r.body)return await Ge(e.contentDocument.body,t,!0)}catch{}return e.cloneNode(!1)}async function ea(e,t){return W(e,HTMLCanvasElement)?Qo(e):W(e,HTMLVideoElement)?Zo(e,t):W(e,HTMLIFrameElement)?Jo(e,t):e.cloneNode(bn(e))}var ta=e=>e.tagName!=null&&e.tagName.toUpperCase()==="SLOT",bn=e=>e.tagName!=null&&e.tagName.toUpperCase()==="SVG";async function ra(e,t,r){var n,o;if(bn(t))return t;let a=[];return ta(e)&&e.assignedNodes?a=re(e.assignedNodes()):W(e,HTMLIFrameElement)&&(!((n=e.contentDocument)===null||n===void 0)&&n.body)?a=re(e.contentDocument.body.childNodes):a=re(((o=e.shadowRoot)!==null&&o!==void 0?o:e).childNodes),a.length===0||W(e,HTMLVideoElement)||await a.reduce((s,i)=>s.then(()=>Ge(i,r)).then(c=>{c&&t.appendChild(c)}),Promise.resolve()),t}function na(e,t,r){let n=t.style;if(!n)return;let o=window.getComputedStyle(e);o.cssText?(n.cssText=o.cssText,n.transformOrigin=o.transformOrigin):Rt(r).forEach(a=>{let s=o.getPropertyValue(a);a==="font-size"&&s.endsWith("px")&&(s=`${Math.floor(parseFloat(s.substring(0,s.length-2)))-.1}px`),W(e,HTMLIFrameElement)&&a==="display"&&s==="inline"&&(s="block"),a==="d"&&t.getAttribute("d")&&(s=`path(${t.getAttribute("d")})`),n.setProperty(a,s,o.getPropertyPriority(a))})}function oa(e,t){W(e,HTMLTextAreaElement)&&(t.innerHTML=e.value),W(e,HTMLInputElement)&&t.setAttribute("value",e.value)}function aa(e,t){if(W(e,HTMLSelectElement)){let n=Array.from(t.children).find(o=>e.value===o.getAttribute("value"));n&&n.setAttribute("selected","")}}function sa(e,t,r){return W(t,Element)&&(na(e,t,r),pn(e,t,r),oa(e,t),aa(e,t)),t}async function ia(e,t){let r=e.querySelectorAll?e.querySelectorAll("use"):[];if(r.length===0)return e;let n={};for(let a=0;a<r.length;a++){let i=r[a].getAttribute("xlink:href");if(i){let c=e.querySelector(i),l=document.querySelector(i);!c&&l&&!n[i]&&(n[i]=await Ge(l,t,!0))}}let o=Object.values(n);if(o.length){let a="http://www.w3.org/1999/xhtml",s=document.createElementNS(a,"svg");s.setAttribute("xmlns",a),s.style.position="absolute",s.style.width="0",s.style.height="0",s.style.overflow="hidden",s.style.display="none";let i=document.createElementNS(a,"defs");s.appendChild(i);for(let c=0;c<o.length;c++)i.appendChild(o[c]);e.appendChild(s)}return e}async function Ge(e,t,r){return!r&&t.filter&&!t.filter(e)?null:Promise.resolve(e).then(n=>ea(n,t)).then(n=>ra(e,n,t)).then(n=>sa(e,n,t)).then(n=>ia(n,t))}var wn=/url\((['"]?)([^'"]+?)\1\)/g,ca=/url\([^)]+\)\s*format\((["']?)([^"']+)\1\)/g,la=/src:\s*(?:url\([^)]+\)\s*format\([^)]+\)[,;]\s*)+/g;function fa(e){let t=e.replace(/([.*+?^${}()|\[\]\/\\])/g,"\\$1");return new RegExp(`(url\\(['"]?)(${t})(['"]?\\))`,"g")}function ua(e){let t=[];return e.replace(wn,(r,n,o)=>(t.push(o),r)),t.filter(r=>!je(r))}async function da(e,t,r,n,o){try{let a=r?ln(t,r):t,s=Fe(t),i;if(o){let c=await o(a);i=tr(c,s)}else i=await Se(a,s,n);return e.replace(fa(t),`$1${i}$3`)}catch{}return e}function ma(e,{preferredFontFormat:t}){return t?e.replace(la,r=>{for(;;){let[n,,o]=ca.exec(r)||[];if(!o)return"";if(o===t)return`src: ${n};`}}):e}function nr(e){return e.search(wn)!==-1}async function Tt(e,t,r){if(!nr(e))return e;let n=ma(e,r);return ua(n).reduce((a,s)=>a.then(i=>da(i,s,t,r)),Promise.resolve(n))}async function Le(e,t,r){var n;let o=(n=t.style)===null||n===void 0?void 0:n.getPropertyValue(e);if(o){let a=await Tt(o,null,r);return t.style.setProperty(e,a,t.style.getPropertyPriority(e)),!0}return!1}async function ha(e,t){await Le("background",e,t)||await Le("background-image",e,t),await Le("mask",e,t)||await Le("-webkit-mask",e,t)||await Le("mask-image",e,t)||await Le("-webkit-mask-image",e,t)}async function pa(e,t){let r=W(e,HTMLImageElement);if(!(r&&!je(e.src))&&!(W(e,SVGImageElement)&&!je(e.href.baseVal)))return;let n=r?e.src:e.href.baseVal,o=await Se(n,Fe(n),t);await new Promise((a,s)=>{e.onload=a,e.onerror=t.onImageErrorHandler?(...c)=>{try{a(t.onImageErrorHandler(...c))}catch(l){s(l)}}:s;let i=e;i.decode&&(i.decode=a),i.loading==="lazy"&&(i.loading="eager"),r?(e.srcset="",e.src=o):e.href.baseVal=o})}async function ga(e,t){let n=re(e.childNodes).map(o=>or(o,t));await Promise.all(n).then(()=>e)}async function or(e,t){W(e,Element)&&(await ha(e,t),await pa(e,t),await ga(e,t))}function Cn(e,t){let{style:r}=e;t.backgroundColor&&(r.backgroundColor=t.backgroundColor),t.width&&(r.width=`${t.width}px`),t.height&&(r.height=`${t.height}px`);let n=t.style;return n!=null&&Object.keys(n).forEach(o=>{r[o]=n[o]}),e}var yn={};async function _n(e){let t=yn[e];if(t!=null)return t;let n=await(await fetch(e)).text();return t={url:e,cssText:n},yn[e]=t,t}async function En(e,t){let r=e.cssText,n=/url\(["']?([^"')]+)["']?\)/g,a=(r.match(/url\([^)]+\)/g)||[]).map(async s=>{let i=s.replace(n,"$1");return i.startsWith("https://")||(i=new URL(i,e.url).href),rr(i,t.fetchRequestInit,({result:c})=>(r=r.replace(s,`url(${c})`),[s,c]))});return Promise.all(a).then(()=>r)}function Rn(e){if(e==null)return[];let t=[],r=/(\/\*[\s\S]*?\*\/)/gi,n=e.replace(r,""),o=new RegExp("((@.*?keyframes [\\s\\S]*?){([\\s\\S]*?}\\s*?)})","gi");for(;;){let c=o.exec(n);if(c===null)break;t.push(c[0])}n=n.replace(o,"");let a=/@import[\s\S]*?url\([^)]*\)[\s\S]*?;/gi,s="((\\s*?(?:\\/\\*[\\s\\S]*?\\*\\/)?\\s*?@media[\\s\\S]*?){([\\s\\S]*?)}\\s*?})|(([\\s\\S]*?){([\\s\\S]*?)})",i=new RegExp(s,"gi");for(;;){let c=a.exec(n);if(c===null){if(c=i.exec(n),c===null)break;a.lastIndex=i.lastIndex}else i.lastIndex=a.lastIndex;t.push(c[0])}return t}async function xa(e,t){let r=[],n=[];return e.forEach(o=>{if("cssRules"in o)try{re(o.cssRules||[]).forEach((a,s)=>{if(a.type===CSSRule.IMPORT_RULE){let i=s+1,c=a.href,l=_n(c).then(u=>En(u,t)).then(u=>Rn(u).forEach(f=>{try{o.insertRule(f,f.startsWith("@import")?i+=1:o.cssRules.length)}catch(d){console.error("Error inserting rule from remote css",{rule:f,error:d})}})).catch(u=>{console.error("Error loading remote css",u.toString())});n.push(l)}})}catch(a){let s=e.find(i=>i.href==null)||document.styleSheets[0];o.href!=null&&n.push(_n(o.href).then(i=>En(i,t)).then(i=>Rn(i).forEach(c=>{s.insertRule(c,s.cssRules.length)})).catch(i=>{console.error("Error loading remote stylesheet",i)})),console.error("Error inlining remote css file",a)}}),Promise.all(n).then(()=>(e.forEach(o=>{if("cssRules"in o)try{re(o.cssRules||[]).forEach(a=>{r.push(a)})}catch(a){console.error(`Error while reading CSS rules from ${o.href}`,a)}}),r))}function ba(e){return e.filter(t=>t.type===CSSRule.FONT_FACE_RULE).filter(t=>nr(t.style.getPropertyValue("src")))}async function wa(e,t){if(e.ownerDocument==null)throw new Error("Provided element is not within a Document");let r=re(e.ownerDocument.styleSheets),n=await xa(r,t);return ba(n)}function Tn(e){return e.trim().replace(/["']/g,"")}function Ca(e){let t=new Set;function r(n){(n.style.fontFamily||getComputedStyle(n).fontFamily).split(",").forEach(a=>{t.add(Tn(a))}),Array.from(n.children).forEach(a=>{a instanceof HTMLElement&&r(a)})}return r(e),t}async function An(e,t){let r=await wa(e,t),n=Ca(e);return(await Promise.all(r.filter(a=>n.has(Tn(a.style.fontFamily))).map(a=>{let s=a.parentStyleSheet?a.parentStyleSheet.href:null;return Tt(a.cssText,s,t)}))).join(`
`)}async function Bn(e,t){let r=t.fontEmbedCSS!=null?t.fontEmbedCSS:t.skipFonts?null:await An(e,t);if(r){let n=document.createElement("style"),o=document.createTextNode(r);n.appendChild(o),e.firstChild?e.insertBefore(n,e.firstChild):e.appendChild(n)}}async function ya(e,t={}){let{width:r,height:n}=Jt(e,t),o=await Ge(e,t,!0);return await Bn(o,t),await or(o,t),Cn(o,t),await mn(o,r,n)}async function Fn(e,t={}){let{width:r,height:n}=Jt(e,t),o=await ya(e,t),a=await Be(o),s=document.createElement("canvas"),i=s.getContext("2d"),c=t.pixelRatio||un(),l=t.canvasWidth||r,u=t.canvasHeight||n;return s.width=l*c,s.height=u*c,t.skipAutoScale||dn(s),s.style.width=`${l}`,s.style.height=`${u}`,t.backgroundColor&&(i.fillStyle=t.backgroundColor,i.fillRect(0,0,s.width,s.height)),i.drawImage(a,0,0,s.width,s.height),s}var ar=640,sr=227,Sn=new Map;function _a(e){let t="";for(let n=0;n<e.length;n+=32768)t+=String.fromCharCode(...e.subarray(n,n+32768));return btoa(t)}async function Qe(e,t="font/woff2"){try{let r=await fetch(e,{mode:"cors"});if(!r.ok)return null;let n=await r.arrayBuffer();return`data:${t};base64,${_a(new Uint8Array(n))}`}catch{return null}}function Ea(e="/assets/card-renderer"){let t=e.replace(/\/+$/,""),r=Sn.get(t);if(r)return r;let n=(async()=>{let[o,a,s,i,c]=await Promise.all([Qe(`${t}/fonts/HapticPro-Regular.woff2`,"font/woff2"),Qe(`${t}/fonts/HapticPro-Extrabold.woff2`,"font/woff2"),Qe(`${t}/fonts/Jali_Greek_Variable_Italic.otf`,"font/otf"),Qe(`${t}/fonts/alteredicons.woff2`,"font/woff2"),Qe(`${t}/fonts/NotoSansSymbols-circled.woff2`,"font/woff2")]);if(!o&&!a&&!s&&!i&&!c)return We(t);let l=[];return o&&l.push(`@font-face{font-family:'HapticPro';src:url('${o}') format('woff2');font-weight:400;font-style:normal;}`),a&&l.push(`@font-face{font-family:'HapticPro';src:url('${a}') format('woff2');font-weight:800;font-style:normal;}`),s&&l.push(`@font-face{font-family:'HapticPro';src:url('${s}') format('opentype');font-weight:400;font-style:italic;}`),i&&l.push(`@font-face{font-family:'alteredicons';src:url('${i}') format('woff2');font-weight:normal;font-style:normal;}`),c&&l.push(`@font-face{font-family:'NotoSansSymbols-circled';src:url('${c}') format('woff2');font-weight:normal;font-style:normal;}`),l.join(`
`)})();return Sn.set(t,n),n}function ir(e){return new Promise((t,r)=>{let n=new Image;n.crossOrigin="anonymous",n.onload=()=>t(n),n.onerror=()=>r(new Error(`Failed to load image: ${e}`)),n.src=e})}var Bt=new Float32Array(256);for(let e=0;e<256;e++)Bt[e]=Math.pow(e/255,563/256);function cr(e){if(e<=0)return 0;if(e>=1)return 255;let t=e<=.0031308?12.92*e:1.055*Math.pow(e,1/2.4)-.055;return Math.max(0,Math.min(255,Math.round(t*255)))}function Ra(e){let t=e.getContext("2d");if(!t)return;let r=t.getImageData(0,0,e.width,e.height),n=r.data;for(let o=0;o<n.length;o+=4){if(n[o+3]===0)continue;let a=Bt[n[o]],s=Bt[n[o+1]],i=Bt[n[o+2]];n[o]=cr(1.3983*a-.3983*s),n[o+1]=cr(s),n[o+2]=cr(-.0429*s+1.0429*i)}t.putImageData(r,0,0)}async function Ta(e,t,r){let n=t.illustrationSource;if(n){if(typeof n=="string")return{img:await ir(n),cleanup:()=>{},adobeRgbSource:Ie(n)};let i=URL.createObjectURL(n);try{return{img:await ir(i),cleanup:()=>URL.revokeObjectURL(i),adobeRgbSource:!1}}catch(c){throw URL.revokeObjectURL(i),c}}let o=oe(t.locale??e.forge?.lang),a=ht(Ue(e,o)),s=[...ut(e,a,{cdnUrl:t.cdnUrl,communityCdnUrl:t.communityCdnUrl,locale:o}),`${r}/img/ALT_OFFICIAL_CARDBACK.png`];for(let i of s)try{return{img:await ir(i),cleanup:()=>{},adobeRgbSource:Ie(i)}}catch{}throw new Error(`No illustration could be loaded for ${e.reference}`)}function Aa(e,t,r=U,n=K){let o=document.createElement("canvas");o.width=r,o.height=n;let a=o.getContext("2d");if(!a)throw new Error("2D canvas context unavailable");let s=e.naturalWidth||e.width||r,i=e.naturalHeight||e.height||n,c=Math.max(r/s,n/i)*(t.zoom/100),l=s*c,u=i*c,f=t.x/100,d=t.y/100,w=(n-u)*d;if(a.fillStyle="#000000",a.fillRect(0,0,r,n),t.flipX){a.save(),a.translate(r,0),a.scale(-1,1);let b=(r-l)*(1-f);a.drawImage(e,b,w,l,u),a.restore()}else{let b=(r-l)*f;a.drawImage(e,b,w,l,u)}return o}function Ba(e){let t=document.createElement("canvas");t.width=ar,t.height=sr;let r=t.getContext("2d");if(!r)throw new Error("2D canvas context unavailable");let n=e.width,o=Math.round(n*sr/ar),a=Math.round(e.height*.21);return r.drawImage(e,0,a,n,o,0,0,ar,sr),t}function At(e,t,r){return new Promise((n,o)=>{e.toBlob(a=>{a?n(a):o(new Error(`Canvas export returned null for ${t}`))},t,r)})}function Ln(){return new Promise(e=>{typeof requestAnimationFrame=="function"?requestAnimationFrame(()=>e()):setTimeout(e,0)})}async function Mn(e,t={}){let r=(t.assetsBaseUrl??"/assets/card-renderer").replace(/\/+$/,""),n=oe(t.locale??e.forge?.lang),o=yt(t.bgTransform??e.artConfig??e.forge?.bgTransform),a=Ue(e,n),s=He[a].blackBleed,i=t.assetWebpQuality??.92,c=t.sdWebpQuality??.9,l=t.hdJpgQuality??.95;await sn(r);let u=await Ea(r),{img:f,cleanup:d,adobeRgbSource:w}=await Ta(e,t,r),b,T;try{b=Aa(f,o,U,K),w&&Ra(b),T=b.toDataURL("image/png")}finally{d()}let C=await At(b,"image/webp",i),B;if((e.cardType?.reference??"").trim().toUpperCase()==="HERO"){let j=Ba(b);B=await At(j,"image/webp",i)}let L=document.createElement("div");L.style.cssText=`position:fixed;left:-99999px;top:0;width:${U}px;height:${K}px;overflow:hidden;pointer-events:none;z-index:-1;`;let H=document.createElement("style");H.textContent=be,L.appendChild(H);let S=we(e,{...t,locale:n,assetsBaseUrl:r,illustrationSource:T,bgTransform:{zoom:100,x:50,y:50,flipX:!1},qrNonce:t.qrNonce??!1});S.element.style.width=`${U}px`,S.element.style.height=`${K}px`,L.appendChild(S.element),document.body.appendChild(L);try{await S.ready,"fonts"in document&&document.fonts?.ready&&await document.fonts.ready,S.relayout(),await Ln(),S.relayout(),await Ln();let j=await Fn(S.element,{width:U,height:K,pixelRatio:1,fontEmbedCSS:u,cacheBust:!1}),Ce=await At(j,"image/webp",c),h=document.createElement("canvas");h.width=U,h.height=K;let x=h.getContext("2d");if(!x)throw new Error("2D canvas context unavailable");x.fillStyle=s?"#000000":"#ffffff",x.fillRect(0,0,U,K),x.drawImage(j,0,0,U,K);let m=await At(h,"image/jpeg",l);return{sdWebp:Ce,hdJpg:m,assetWebp:C,...B?{heroWebp:B}:{}}}finally{S.cleanup(),L.remove()}}var Fa="https://cards.alteredcore.org",Sa="/assets/card-renderer",La=16,Ft=new Map,St=new Map,lr=new Map;function fr(){if(typeof window>"u")return{};let e=window.AC_CDN_CONFIG,t=window.ALTERED_RENDER_CONFIG;return{...e?.cdnUrl?{cdnUrl:e.cdnUrl}:{},...e?.communityCdnUrl?{communityCdnUrl:e.communityCdnUrl}:{},...e?.cardsApiUrl?{cardsApiUrl:e.cardsApiUrl}:{},...t}}function ur(e,t){return(e&&e.trim()?e:t).replace(/\/+$/,"")}function kn(e){if(Array.isArray(e))return e;if(e&&typeof e=="object"){let t=e;if(Array.isArray(t.cards))return t.cards;if(Array.isArray(t.items))return t.items;if(Array.isArray(t["hydra:member"]))return t["hydra:member"];let r=Object.values(t).filter(n=>!!(n&&typeof n=="object"&&"reference"in n));if(r.length>0)return r}return[]}async function Nn(e,t,r){let n=encodeURIComponent(t),o=[`${e}/api/cards/reference/${n}?locale=${r}`,`${e}/api/cards?reference=${n}&locale=${r}`];for(let a of o)try{let s=await fetch(a,{headers:{Accept:"application/json"}});if(!s.ok)continue;let i=await s.json();if(i&&typeof i=="object"&&"reference"in i)return i;let c=kn(i),l=c.find(u=>u.reference===t)??c[0];if(l)return l}catch{}return null}async function Ma(e,t,r){lr.delete(e);let n=St.get(e)??[];if(St.delete(e),n.length===0)return;let o=[...new Set(n.map(i=>i.ref))],a=new Map;try{let i=await fetch(`${t}/api/cards/batch?locale=${r}`,{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({references:o})});if(i.ok){let c=await i.json();for(let l of kn(c))l?.reference&&a.set(l.reference,l)}}catch{}let s=o.filter(i=>!a.has(i));s.length>0&&await Promise.all(s.map(async i=>{a.set(i,await Nn(t,i,r))}));for(let i of n)i.resolve(a.get(i.ref)??null)}function Pn(e,t={}){let r=fr(),n=ur(t.apiUrl??r.cardsApiUrl,Fa),o=oe(t.locale??r.locale),a=`${n}|${o}|${e}`,s=Ft.get(a);if(s)return s;let l=((t.fetchMode??r.fetchMode??"batch")==="single"?Nn(n,e,o):new Promise((u,f)=>{let d=`${n}|${o}`,w=St.get(d)??[];w.push({ref:e,resolve:u,reject:f}),St.set(d,w),lr.has(d)||lr.set(d,setTimeout(()=>void Ma(d,n,o),La))})).catch(u=>{throw Ft.delete(a),u});return Ft.set(a,l),l}function zs(){Ft.clear()}var ka=`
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
`,dr=class extends HTMLElement{static get observedAttributes(){return["ref","locale","collection","mode","api-url","cdn-url","community-cdn-url","assets-url","fetch-mode","eager"]}_card=null;_handle=null;_renderSeq=0;_shadow;constructor(){super(),this._shadow=this.attachShadow({mode:"open"})}get ref(){return this.getAttribute("ref")??""}set ref(t){this.setAttribute("ref",t)}get locale(){return oe(this.getAttribute("locale")??fr().locale)}set locale(t){this.setAttribute("locale",t)}get mode(){return(this.getAttribute("mode")??"").trim().toLowerCase()}set mode(t){this.setAttribute("mode",t)}get card(){return this._card}set card(t){this._card=t,this.isConnected&&this.render()}connectedCallback(){this.render()}disconnectedCallback(){this.disposeHandle()}attributeChangedCallback(){this.isConnected&&this.render()}disposeHandle(){this._handle&&(this._handle.cleanup(),this._handle=null)}ensureShadowStyles(t){if(_t(document,t),!this._shadow.querySelector("style[data-ac-wc]")){let r=document.createElement("style");r.setAttribute("data-ac-wc","true"),r.textContent=`${We(t)}
${be}
${ka}`,this._shadow.appendChild(r)}}clearShadowContent(){for(let t of[...this._shadow.childNodes])t instanceof HTMLStyleElement&&t.hasAttribute("data-ac-wc")||this._shadow.removeChild(t)}markReady(t=""){if(this.dataset.ready="true",!this.querySelector("canvas[data-ac-ready]")){let r=document.createElement("canvas");r.width=744,r.height=1039,r.hidden=!0,r.setAttribute("aria-hidden","true"),r.dataset.acReady="true",this.appendChild(r)}this.dispatchEvent(new CustomEvent("card-rendered",{detail:{reference:this.ref,frameType:t},bubbles:!0}))}renderQrCodeOnly(t,r,n,o){let a=document.createElement("div");a.className="ac-wc-prebuilt";let s=document.createElement("img");s.className="ac-wc-prebuilt-img",s.alt=z(t.name,r)||t.reference,s.crossOrigin="anonymous",this.hasAttribute("eager")&&s.setAttribute("fetchpriority","high");let i=(t.hasCommunityImages?Yt(t.reference,{locale:r,cdnUrl:n,communityCdnUrl:o,hasCommunityImages:!0,imageVersion:t.imageVersion}):z(t.imagePath,r))||Yt(t.reference,{locale:r,cdnUrl:n,communityCdnUrl:o,hasCommunityImages:t.hasCommunityImages,imageVersion:t.imageVersion}),c=xe(t),l=bt(t.reference,c,!1),{size:u,path:f}=xt(l),d=document.createElement("div");d.className="ac-card-qr",d.innerHTML=`<svg viewBox="0 0 ${u} ${u}" xmlns="http://www.w3.org/2000/svg"><path d="${f}" fill="#000000"/></svg>`;let w=()=>this.markReady("qrcode");s.addEventListener("load",w,{once:!0}),s.addEventListener("error",w,{once:!0}),s.src=i,a.appendChild(s),a.appendChild(d),this.clearShadowContent(),this._shadow.appendChild(a)}async render(){let t=++this._renderSeq,r=fr(),n=ur(this.getAttribute("assets-url")??r.assetsBaseUrl,Sa),o=ur(this.getAttribute("cdn-url")??r.cdnUrl,Ht),a=this.getAttribute("community-cdn-url")??r.communityCdnUrl,s=this.getAttribute("api-url")??r.cardsApiUrl,i=this.locale;this.ensureShadowStyles(n),delete this.dataset.ready,this.disposeHandle();let c=this._card,l=this.ref.trim();if(!c||l&&c.reference!==l){if(!l){this.clearShadowContent();return}this.clearShadowContent();let f=document.createElement("div");if(f.className="ac-wc-loading",this._shadow.appendChild(f),c=await Pn(l,{apiUrl:s,locale:i,fetchMode:this.getAttribute("fetch-mode")??void 0}),t!==this._renderSeq||!this.isConnected)return;c||(c={reference:l})}if(this.mode==="qrcode"){this.renderQrCodeOnly(c,i,o,a);return}let u=we(c,{locale:i,assetsBaseUrl:n,cdnUrl:o,communityCdnUrl:a,eager:this.hasAttribute("eager")});if(t!==this._renderSeq||!this.isConnected){u.cleanup();return}this._handle=u,this.clearShadowContent(),this._shadow.appendChild(u.element),await u.ready,!(t!==this._renderSeq||!this.isConnected)&&this.markReady(u.element.dataset.frameType??"")}};function $n(e="altered-card"){typeof customElements<"u"&&!customElements.get(e)&&customElements.define(e,dr)}var Na={version:"1.0.0",init(e={}){typeof window<"u"&&(window.ALTERED_RENDER_CONFIG={...window.ALTERED_RENDER_CONFIG,...e}),$n()},render(e,t={}){return we(e,t)},mount(e,t,r={}){let n=we(t,r);return e.replaceChildren(n.element),n},async mountFromApi(e,t,r={}){let n=await Pn(t,{apiUrl:r.apiUrl,locale:r.locale})??{reference:t},o=we(n,r);return e.replaceChildren(o.element),o},exportImages(e,t={}){return Mn(e,t)},DEFAULT_ART_CONFIG:hr,pickCanonicalCommon:pr,toCardRenderDataFromApi:gr};typeof window<"u"&&(window.AlteredRender=Na,$n());})();
