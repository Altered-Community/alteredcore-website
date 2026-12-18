"use strict";(()=>{var $t="https://cdn.alteredcore.org",Fn=["en","fr","es","de","it"],Ln={en:"en_US",fr:"fr_FR",es:"es_ES",de:"de_DE",it:"it_IT"};function oe(e){let t=(e??"en").trim().toLowerCase().slice(0,2);return Fn.includes(t)?t:"en"}function z(e,t="en"){if(e==null)return"";if(typeof e=="string")return e;let r=oe(t),n=Ln[r];return e[r]||e[n]||e.en||e.en_US||Object.values(e).find(o=>typeof o=="string"&&o.length>0)||""}var ir=/^((?:ALT|FAN)_([A-Z0-9]+)_[A-Z]+_[A-Z]{2}_\d+)_U(?:_\d+)?$/i;function _e(e){return e.trim().split("_")[1]??""}function cr(e){return e.trim().split("_")[3]??""}function Sn(e){return e.trim().toUpperCase().startsWith("FAN_")}function Mn(e){return ir.test(e.trim())}function kn(e){return ir.exec(e.trim())?.[1]??null}function Nn(e){return e.trim().replace(/_U_\d+$/i,"_U")}function lr(e){switch(/_([CRUE])\d*(?:_\d+)?$/i.exec(e.trim())?.[1]?.toUpperCase()){case"R":return"RARE";case"U":return"UNIQUE";case"E":return"EXALTED";default:return"COMMON"}}function ct(e,t){return t&&t>0?`${e}?v=${t}`:e}function Ne(e){return(e&&e.trim()?e:$t).replace(/\/+$/,"")}function It(e,t={}){let r=oe(t.locale),n=_e(e);if(t.hasCommunityImages){let a=Ne(t.communityCdnUrl??t.cdnUrl);return ct(`${a}/community/cards/${r}/${n}/${e}.webp`,t.imageVersion)}return`${Ne(t.cdnUrl)}/cards/${r}/${n}/${e}.webp`}function lt(e,t="T1",r={}){let n=(e.reference??"").trim(),o=e.set?.reference||_e(n),a=r.hasCommunityImages??e.hasCommunityImages??!1,i=r.imageVersion??e.imageVersion??0,s=Ne(r.communityCdnUrl??r.cdnUrl),c=Ne(r.cdnUrl),l=[];if(a&&n&&o){let f=Nn(n);l.push(ct(`${s}/community/cards/assets/${o}/${f}.webp`,i),ct(`${s}/community/illustrations/${o}/${f}_FRAMELESS_${t}.webp`,i))}if(Mn(n)){let f=kn(n);f&&o&&(l.push(`${c}/illustrations/${o}/${f}_U_FRAMELESS_${t}.webp`),o==="COREKS"&&l.push(`${c}/illustrations/CORE/${f.replace("_COREKS_","_CORE_")}_U_FRAMELESS_${t}.webp`),t!=="T1"&&l.push(`${c}/illustrations/${o}/${f}_U_FRAMELESS_T1.webp`),l.push(`${c}/cards/assets/${o}/${f}_U.webp`))}else if(n&&o){let f=n.split("_"),d=f.length>=6?`${f.slice(0,5).join("_")}_${f[5].charAt(0)}`:n;if(!Sn(n)){if(l.push(`${c}/illustrations/${o}/${d}_FRAMELESS_${t}.webp`),o==="COREKS"){let w=d.replace("_COREKS_","_CORE_");l.push(`${c}/illustrations/CORE/${w}_FRAMELESS_${t}.webp`)}if(t!=="T1"&&(l.push(`${c}/illustrations/${o}/${d}_FRAMELESS_T1.webp`),o==="COREKS")){let w=d.replace("_COREKS_","_CORE_");l.push(`${c}/illustrations/CORE/${w}_FRAMELESS_T1.webp`)}l.push(`${c}/cards/assets/${o}/${n}.webp`)}}if(Array.isArray(e.assets))for(let f of e.assets)typeof f=="string"&&f.length>0&&!l.includes(f)&&l.push(f);let u=z(e.imagePath,r.locale);return u&&!l.includes(u)&&l.push(u),[...new Set(l)]}function fr(e,t={}){let r=e?.reference,n=t.setHasLogo??e?.hasLogo??!1;if(!r||!n)return null;let o=(t.setLogoExtension??e?.logoExtension??"svg").replace(/^\./,"").toLowerCase(),a=t.setLogoVersion??e?.logoVersion??0,i=Ne(t.communityCdnUrl??t.cdnUrl);return ct(`${i}/community/assets/logos/${r}.${o}`,a)}var Pn={R:{glyph:"\uE024",scale:1,title:"Reserve"},J:{glyph:"\uE026",scale:.8,title:"Play"},H:{glyph:"\uE023",scale:1,title:"Hand"},T:{glyph:"\uE027",scale:1,title:"Exhaust"},D:{glyph:"\uE029",scale:1.2,title:"Discard from Reserve"},O:{glyph:"\uE02D",scale:1,title:"Ocean"},M:{glyph:"\uE025",scale:1,title:"Mountain"},V:{glyph:"\uE037",scale:1,title:"Forest"},I:{glyph:"\uE02F",scale:.8,title:"Initiative"}},ur="\uE02E",$n=["\u24EA","\u2776","\u2777","\u2778","\u2779","\u277A","\u277B","\u277C","\u277D","\u277E"],In=/\[\[(.*?)\]\]|\[\]|\[(.*?)\]|\{([A-Za-z0-9])\}|[()#]/g,vn=65,On=55,Dn=/^\s*#?\[{1,2}(?:Completed|Accomplie|Completada|Vollbracht|Eseguita)\]{1,2}/i;function Ot(e){return e.replace(/#/g,"").replace(/\{[A-Za-z0-9]\}/g,"X").replace(/\[\]/g,"").replace(/\r?\n| {2,}/g," ").trim().length}function $e(e){if(!e?.trim())return{main:"",completed:""};let t=e.split(/  |\r?\n/),r=t.findIndex(n=>Dn.test(n));return r===-1?{main:e,completed:""}:{main:t.slice(0,r).join(`
`).trim(),completed:t.slice(r).join(`
`).trim()}}function Ee(e){return e?.trim()?e.split(/  |\r?\n/).map(Hn).filter(t=>t.some(r=>r.kind!=="text"||r.text.trim().length>0)):[]}function Hn(e){let t=[],r=0,n=!1,o=(i,s={})=>{if(!i)return;let c={...s,...r>0?{italic:!0}:{},...n?{gold:!0}:{}},l=t[t.length-1];l?.kind==="text"&&Un(l,c)?l.text+=i:t.push({kind:"text",text:i,...c})},a=0;for(let i of e.matchAll(In)){let s=i.index??0;o(e.slice(a,s)),a=s+i[0].length;let[c,l,u,f]=i;if(l!==void 0)o(l,{bold:!0,underline:!0});else if(c==="[]")o(" ");else if(u!==void 0)o(u,{bold:!0});else if(c==="#")n?n=!1:e.indexOf("#",a)!==-1?n=!0:o("#");else if(f!==void 0){let d=Pn[f.toUpperCase()];d?t.push({kind:"icon",...d,...n?{gold:!0}:{}}):/\d/.test(f)?t.push({kind:"number",glyph:$n[Number(f)],text:f,...n?{gold:!0}:{}}):o(f,{bold:!0})}else c==="("?(o("("),r++):(r=Math.max(0,r-1),o(")"))}return o(e.slice(a)),t}function Un(e,t){return!!e.bold==!!t.bold&&!!e.italic==!!t.italic&&!!e.underline==!!t.underline&&!!e.gold==!!t.gold}var Yn={"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"};function Pe(e){return e.replace(/[&<>"']/g,t=>Yn[t])}function ft(e){return e.map(t=>`<span class="ac-card-line">${t.map(qn).join("")}</span>`).join("")}function qn(e){if(e.kind==="icon"){let r=Pe(e.title);return`<span class="${e.gold?"glyph gold":"glyph"}" role="img" style="font-size:${e.scale}em" aria-label="${r}" title="${r}">${Pe(e.glyph)}</span>`}if(e.kind==="number")return`<span class="${e.gold?"num gold":"num"}" role="img" aria-label="${Pe(e.text)}">${Pe(e.glyph)}</span>`;let t=[e.bold&&"b",e.italic&&"i",e.underline&&"u",e.gold&&"gold"].filter(Boolean).join(" ");return`<span${t?` class="${t}"`:""}>${Pe(e.text)}</span>`}function Dt(e){return e.reduce((r,n)=>r+n.reduce((o,a)=>o+(a.kind==="text"?a.text.length:1),0),0)+Math.max(0,e.length-1)}function Ie(e,t="en"){return e?(Array.isArray(e)?e:[e]).map(n=>z(n,t)).filter(Boolean).join("  "):""}function vt(e,t,r){return r.reduce((n,[o,a])=>e>=o?a:n,t)}function dr(e,t=1,r=31,n=!1){if(n){let i=e+Math.max(0,t-1)*32,s=vt(i,28,[[75,25],[105,22],[135,20],[175,18],[220,16]]);return Math.min(r,s)}let o=e+Math.max(0,t-3)*vn,a=vt(o,31,[[180,28],[250,25],[330,22],[420,19],[520,17],[640,15]]);return Math.min(r,a)}function mr(e,t=1){let r=e+Math.max(0,t-2)*On;return vt(r,25,[[120,22],[180,19],[250,16],[330,14]])}var U=744,K=1039,hr=["AX","BR","LY","MU","OR","YZ","NE"],br=/_(?:OR_85|BR_105|AX_130)_C(?:_\d+)?$/i,Xn=4,pr={axiom:"AX",ax:"AX",bravos:"BR",br:"BR",lyra:"LY",ly:"LY",muna:"MU",mu:"MU",ordis:"OR",or:"OR",yzmir:"YZ",yz:"YZ","no faction":"NE",neutral:"NE",neutre:"NE",ne:"NE"},zn={AX:"Axiom",BR:"Bravos",LY:"Lyra",MU:"Muna",OR:"Ordis",YZ:"Yzmir",NE:""},Cr=new Set(["ALIZE","BISE","CORE","COREKS","CYCLONE","DUSTER","EOLE","FUGUE"]),gr={landmark:{en:"(Play me in your Landmarks. I can't gain Fleeting.)",fr:"(Jouez-moi dans vos Rep\xE8res. Je ne peux pas gagner Fugace.)",es:"(Ju\xE9game en tus hitos. No puedo ganar Fugacidad.)",de:"(Spiele mich in deinen Wahrzeichen-Bereich. Ich kann nicht Verg\xE4nglich erhalten.)",it:"(Giocami nei tuoi Fulcri. Non posso ottenere Fugace.)"},expedition:{en:"(Play me in one of your Expeditions. If my Expedition moves forward, I go to Reserve at Rest.)",fr:"(Jouez-moi dans l'une de vos Exp\xE9ditions. Si mon Exp\xE9dition avance, je vais en R\xE9serve au Repos.)",es:"(Ju\xE9game en una de tus expediciones. Si mi expedici\xF3n avanza, voy a la reserva agotado.)",de:"(Spiele mich in eine deiner Expeditionen. Wenn meine Expedition vorr\xFCckt, gehe ich ersch\xF6pft in die Reserve.)",it:"(Giocami in una delle tue spedizioni. Se la mia spedizione avanza, vado nella Riserva esaurito.)"},feat:{en:"(Play me in your Landmarks. I can't gain Fleeting. Complete me to unlock my last effect.)",fr:"(Jouez-moi dans vos Rep\xE8res. Je ne peux pas gagner Fugace. Accomplissez-moi pour d\xE9bloquer mon dernier effet.)",es:"(Ju\xE9game en tus hitos. No puedo ganar Fugacidad. Compl\xE9tame para desbloquear mi \xFAltimo efecto.)",de:"(Spiele mich in deinen Wahrzeichen-Bereich. Ich kann nicht Verg\xE4nglich erhalten. Vollbringe mich, um meinen letzten Effekt freizuschalten.)",it:"(Giocami nei tuoi Fulcri. Non posso ottenere Fugace. Eseguimi per sbloccare il mio ultimo effetto.)"},token_landmark:{en:"(I'm created in Landmarks by other cards. If I would go anywhere else, remove me from the game.)",fr:"(Je suis cr\xE9\xE9 dans les Rep\xE8res par d'autres cartes. Si je vais dans une autre zone, retirez-moi du jeu.)",es:"(Soy creado en los hitos por otras cartas. Si fuera a ir a cualquier otra zona, ret\xEDrame del juego.)",de:"(Ich werde von anderen Karten im Wahrzeichen-Bereich erschaffen. Falls ich woanders hingehen w\xFCrde, entferne mich aus dem Spiel.)",it:"(Vengo creato nei Fulcri da altre carte. Se dovessi andare altrove, rimuovimi dal gioco.)"}};function yr(e,t){return gr[e][t]??gr[e].en}var xr={en:{reserve:"RESERVE",landmarks:"LANDMARKS"},fr:{reserve:"R\xC9SERVE",landmarks:"REP\xC8RES"},es:{reserve:"RESERVA",landmarks:"HITOS"},de:{reserve:"RESERVE",landmarks:"WAHRZEICHEN"},it:{reserve:"RISERVA",landmarks:"FULCRI"}};function _r(e){return xr[e]??xr.en}function ut(e){let t=e.faction?.code?.trim().toUpperCase();if(t&&hr.includes(t))return t;let r=e.faction?.name?.trim().toLowerCase();if(r&&pr[r])return pr[r];let n=cr(e.reference??"").toUpperCase();return hr.includes(n)?n:"AX"}function we(e){let t=(e.cardRarity?.reference??e.rarity?.reference??lr(e.reference??"")).trim().toUpperCase();return t==="RARE"||t==="R"||t==="R1"||t==="R2"?"RARE":t==="EXALTED"||t==="E"?"EXALTED":t==="UNIQUE"||t==="U"?"UNIQUE":"COMMON"}function Re(e){return(e.cardType?.reference??"").trim().toUpperCase()}function Er(e,t){let r=t.toUpperCase();return(e.cardSubTypes??[]).some(n=>(n.reference??"").trim().toUpperCase()===r)}function Kn(e){return/_R2(?:_|$)/i.test(e.trim())}function Rr(e){let t=Re(e);return(t==="PERMANENT"||t==="LANDMARK_PERMANENT")&&Er(e,"FEAT")}function Ht(e){let t=Re(e);return t==="EXPEDITION_PERMANENT"||(t==="PERMANENT"||t==="LANDMARK_PERMANENT")&&Er(e,"EXPEDITION")}function wr(e){let t=Re(e);return!Ht(e)&&!Rr(e)&&(t==="PERMANENT"||t==="LANDMARK_PERMANENT")}function jn(e){return Re(e)==="TOKEN"&&typeof e.recallCost=="number"&&Number.isFinite(e.recallCost)&&e.recallCost>0}function ve(e,t="en"){let r=e.forge?.frameType;if(r&&r in Oe)return r;let n=Re(e),o=ut(e),a=we(e),i=z(e.mainEffect,t),s=Ot(i),c=Ee(i).length,l=Ie(e.echoEffect,t).trim().length>0,u=s>=200||c>=Xn,f=l?u?2:1:u?4:3,d=s>=155||c>=3,w=l?d?2:1:d?4:3;if(n==="HERO")return"hero_c_1";if(n==="TOKEN_LANDMARK_PERMANENT")return o==="NE"?"tok_ne_perm":"tok_perm";if(n==="TOKEN"||n==="TOKEN_MANA"){if(jn(e))return s>=70||c>=2?"tok_recall_2":"tok_recall_1";let B=s>=100||c>=3||n==="TOKEN_MANA";return o==="NE"?B?"tok_ne_2":"tok_ne_1":B?"tok_c_2":"tok_c_1"}if(a==="UNIQUE")return`char_u_${f}`;if(Rr(e)){let B=$e(i),b=Ot(B.main),A=Ee(B.main).length,S=b>=135||A>=3?2:1;return a==="EXALTED"?`feat_e_${S}`:a==="RARE"?Kn(e.reference??"")?`feat_r_oof_${S}`:`feat_r_${S}`:`feat_c_${S}`}if(a==="EXALTED")return wr(e)?o==="AX"||o==="OR"?`perm_e_${w}`:`perm_r_${w}`:Ht(e)?`expperm_r_${w}`:n==="SPELL"?`spell_e_${f}`:`char_e_${f}`;let C=a==="RARE"?"r":"c";return Ht(e)?`expperm_${C}_${w}`:wr(e)?`perm_${C}_${w}`:n==="SPELL"?`spell_${C}_${f}`:`char_${C}_${f}`}function dt(e){return e.endsWith("_2")?"T2":e.endsWith("_3")?"T3":e.endsWith("_4")?"T4":"T1"}var Oe={char_c_1:{category:"character",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},char_c_2:{category:"character",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:53.6,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},char_c_3:{category:"character",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},char_c_4:{category:"character",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.3,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},char_r_1:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},char_r_2:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:53.6,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},char_r_3:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},char_r_4:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.3,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},char_u_1:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:61.1,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},char_u_2:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:53,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},char_u_3:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.5,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},char_u_4:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:62.7,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},char_e_1:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:7,boxTop:61.4,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},char_e_2:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:7,boxTop:53.8,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0},char_e_3:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:7,boxTop:69.1,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},char_e_4:{category:"character",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:7,boxTop:61.6,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1},perm_c_1:{category:"landpermanent",blackBleed:!0,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:68.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},perm_c_2:{category:"landpermanent",blackBleed:!0,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:61.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},perm_c_3:{category:"landpermanent",blackBleed:!0,cardNameY:58.4,cardTypeY:62.4,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},perm_c_4:{category:"landpermanent",blackBleed:!0,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27},perm_r_1:{category:"landpermanent",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:68.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},perm_r_2:{category:"landpermanent",blackBleed:!1,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:61.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},perm_r_3:{category:"landpermanent",blackBleed:!1,cardNameY:58.4,cardTypeY:62.4,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},perm_r_4:{category:"landpermanent",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"landmark",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27},perm_e_1:{category:"landpermanent",blackBleed:!1,cardNameY:58.4,cardTypeY:62.4,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.7,permanentTextColor:"#FFFFFF",permanentReminderKind:"landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,bakedFugueLogo:!0,maxEffectPx:27,compactNarrow:!0},perm_e_2:{category:"landpermanent",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#FFFFFF",permanentReminderKind:"landmark",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,bakedFugueLogo:!0,maxEffectPx:27},perm_e_3:{category:"landpermanent",blackBleed:!1,cardNameY:58.4,cardTypeY:62.4,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.7,permanentTextColor:"#FFFFFF",permanentReminderKind:"landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,bakedFugueLogo:!0,maxEffectPx:27,compactNarrow:!0},perm_e_4:{category:"landpermanent",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#FFFFFF",permanentReminderKind:"landmark",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,bakedFugueLogo:!0,maxEffectPx:27},expperm_c_1:{category:"exppermanent",blackBleed:!0,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:68.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},expperm_c_2:{category:"exppermanent",blackBleed:!0,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:61.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},expperm_c_3:{category:"exppermanent",blackBleed:!0,cardNameY:58.4,cardTypeY:62.4,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},expperm_c_4:{category:"exppermanent",blackBleed:!0,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27},expperm_r_1:{category:"exppermanent",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:68.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},expperm_r_2:{category:"exppermanent",blackBleed:!1,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:61.9,boxBottom:81.5,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},expperm_r_3:{category:"exppermanent",blackBleed:!1,cardNameY:58.4,cardTypeY:62.4,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},expperm_r_4:{category:"exppermanent",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"expedition",effectsX:8,boxTop:69,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27},feat_c_1:{category:"feat",blackBleed:!0,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:68.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_c_2:{category:"feat",blackBleed:!0,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:61.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_r_1:{category:"feat",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:68.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_r_2:{category:"feat",blackBleed:!1,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:61.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_r_oof_1:{category:"feat",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:68.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_r_oof_2:{category:"feat",blackBleed:!1,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#000000",permanentReminderKind:"feat",effectsX:8,boxTop:61.9,boxBottom:81.7,effectsColor:"#000000",hasEchoBox:!0,maxEffectPx:27},feat_e_1:{category:"feat",blackBleed:!1,cardNameY:51.5,cardTypeY:55.55,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:64.4,permanentTextColor:"#FFFFFF",permanentReminderKind:"feat",effectsX:8,boxTop:68.9,boxBottom:81.7,effectsColor:"#FFFFFF",hasEchoBox:!0,maxEffectPx:27},feat_e_2:{category:"feat",blackBleed:!1,cardNameY:44.2,cardTypeY:48.2,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,permanentTextY:57.3,permanentTextColor:"#FFFFFF",permanentReminderKind:"feat",effectsX:8,boxTop:61.9,boxBottom:81.7,effectsColor:"#FFFFFF",hasEchoBox:!0,maxEffectPx:27},spell_c_1:{category:"spell",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},spell_c_2:{category:"spell",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:53.6,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},spell_c_3:{category:"spell",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},spell_c_4:{category:"spell",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},spell_r_1:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},spell_r_2:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:53.6,boxBottom:81.9,effectsColor:"#000000",hasEchoBox:!0},spell_r_3:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},spell_r_4:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},spell_e_1:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.2,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0,exaltedSpellPanel:!0},spell_e_2:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:53.6,boxBottom:81.9,effectsColor:"#FFFFFF",hasEchoBox:!0,exaltedSpellPanel:!0},spell_e_3:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,exaltedSpellPanel:!0},spell_e_4:{category:"spell",blackBleed:!1,cardNameY:8.35,cardTypeY:12.35,showMainCost:!0,showRecallCost:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,boxTop:61.3,boxBottom:93.7,effectsColor:"#FFFFFF",hasEchoBox:!1,exaltedSpellPanel:!0},hero_c_1:{category:"hero",blackBleed:!1,cardNameY:9.15,cardTypeY:13.45,showMainCost:!1,showRecallCost:!1,showBiomes:!1,showHeroStats:!0,effectsX:8,boxTop:68.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},tok_c_1:{category:"token",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!1,showRecallCost:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:80.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},tok_c_2:{category:"token",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!1,showRecallCost:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},tok_recall_1:{category:"token",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!1,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:80.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},tok_recall_2:{category:"token",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!1,showRecallCost:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},tok_perm:{category:"token",blackBleed:!0,cardNameY:58.4,cardTypeY:62.4,showMainCost:!1,showRecallCost:!1,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"token_landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},tok_ne_1:{category:"token",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!1,showRecallCost:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:80.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0},tok_ne_2:{category:"token",blackBleed:!0,cardNameY:8.35,cardTypeY:12.35,showMainCost:!1,showRecallCost:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,boxTop:69.2,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1},tok_ne_perm:{category:"token",blackBleed:!0,cardNameY:58.4,cardTypeY:62.4,showMainCost:!1,showRecallCost:!1,showBiomes:!1,showHeroStats:!1,permanentTextY:72.85,permanentTextColor:"#000000",permanentReminderKind:"token_landmark",effectsX:8,boxTop:77.4,boxBottom:93.7,effectsColor:"#000000",hasEchoBox:!1,maxEffectPx:27,compactNarrow:!0}};function Tr(e,t){if(e==="NE"){if(t==="tok_ne_perm"||t==="tok_perm")return"frames/OFFICIAL/NE/ALT_NE_FRAME_TOKEN-PERMANENT.png";if(t==="tok_ne_2"||t==="tok_c_2")return"frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_T3.png";if(t.startsWith("tok_"))return"frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_T0.png";e="AX"}let r=e,n=t.slice(-1);return t.startsWith("char_c_")?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_CHARACTER_T${n}.png`:t.startsWith("char_r_")?`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_CHARACTER_T${n}.png`:t.startsWith("char_u_")?`frames/OFFICIAL/${r}/ALT_${r}_U_FRAME_CHARACTER_T${n}.png`:t.startsWith("char_e_")?`frames/OFFICIAL/${r}/ALT_${r}_E_FRAME_EXALTED_CHARACTER_T${n}.png`:t.startsWith("perm_c_")?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_PERMANENT_T${n}.png`:t.startsWith("perm_r_")?`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_PERMANENT_T${n}.png`:t.startsWith("perm_e_")?r==="AX"||r==="OR"?`frames/OFFICIAL/${r}/ALT_${r}_E_FRAME_EXALTED_PERMANENT_T${n}.png`:`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_PERMANENT_T${n}.png`:t.startsWith("expperm_c_")?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_PERMANENT_T${n}.png`:t.startsWith("expperm_r_")?`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_PERMANENT_T${n}.png`:t==="feat_c_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_C_T1.png`:t==="feat_c_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_C_T2.png`:t==="feat_r_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_R_T1.png`:t==="feat_r_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_R_T2.png`:t==="feat_r_oof_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_R_F${r}_T1.png`:t==="feat_r_oof_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_R_F${r}_T2.png`:t==="feat_e_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_E_T1.png`:t==="feat_e_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_PROWESS_E_T2.png`:t.startsWith("spell_c_")?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_SPELL_T${n}.png`:t.startsWith("spell_r_")?`frames/OFFICIAL/${r}/ALT_${r}_R_FRAME_SPELL_T${n}.png`:t.startsWith("spell_e_")?`frames/OFFICIAL/${r}/ALT_${r}_E_FRAME_SPELL_FULL.png`:t==="hero_c_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_HERO.png`:t==="tok_c_1"||t==="tok_ne_1"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_TOKEN_T0.png`:t==="tok_c_2"||t==="tok_ne_2"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_TOKEN_T3.png`:t==="tok_recall_1"?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_TOKEN_RECALL_T0.png`:t==="tok_recall_2"?`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_TOKEN_RECALL_T3.png`:t==="tok_perm"||t==="tok_ne_perm"?`frames/OFFICIAL/${r}/ALT_${r}_FRAME_TOKEN-PERMANENT.png`:`frames/OFFICIAL/${r}/ALT_${r}_C_FRAME_CHARACTER_T1.png`}function Ar(e){let t=e.filter(a=>a>0),r=Math.max(...e),n=t.length?Math.min(...t):null,o=e.every(a=>a>0);return e.map(a=>a===0?"zero":a===r&&e.filter(i=>i===r).length===1&&t.length>=2?"best":a===n&&t.filter(i=>i===n).length===1&&o?"small":"normal")}var Br={zero:"ZERO",small:"SMALL",normal:"MID",best:"BIG"},mt=[{key:"forest",file:"FOREST",row:"f",label:"Forest"},{key:"mountain",file:"MOUNTAIN",row:"m",label:"Mountain"},{key:"ocean",file:"OCEAN",row:"o",label:"Ocean"}];function Fr(e,t){let r=e.collectorNumberFormatedId??e.collectorNumberFormatted;if(r){let s=t?.trim().toUpperCase().slice(0,2);return s&&/^(EN|FR|ES|DE|IT)$/.test(s)&&/-(?:EN|FR|ES|DE|IT)$/i.test(r)?r.replace(/-(?:EN|FR|ES|DE|IT)$/i,`-${s}`):r}let n=e.reference??"",o=n.split("_"),a=o.length>=6?o.slice(3).join("-"):n,i=e.set?.code??"";return i?`${i}-${a}`:a}function Lr(e,t="en"){let r=z(e.cardType?.name,t),n=(e.cardSubTypes??[]).map(o=>z(o.name,t)).filter(Boolean).join(", ");if(n)return`${r} - ${n}`;if(Re(e)==="HERO"&&r){let o=e.faction?.name?.trim()||zn[ut(e)];if(o&&!r.toLowerCase().includes(o.toLowerCase())){let a=t.trim().toLowerCase().slice(0,2);return a==="en"?`${o} ${r}`:a==="de"?`${o}-${r}`:`${r} ${o}`}}return r}function Sr(e){if(e.artists?.length){let t=e.artists.map(r=>r.name||r.nickName||"").filter(Boolean);if(t.length)return t.join(" - ")}return typeof e.artist=="string"?e.artist:e.artist&&typeof e.artist=="object"?e.artist.name??e.artist.nickName??"":""}var Te=function(e,t){let o=e,a=De[t],i=null,s=0,c=null,l=[],u={},f=function(h,x){s=o*4+17,i=(function(m){let g=new Array(m);for(let p=0;p<m;p+=1){g[p]=new Array(m);for(let _=0;_<m;_+=1)g[p][_]=null}return g})(s),d(0,0),d(s-7,0),d(0,s-7),B(),C(),A(h,x),o>=7&&b(h),c==null&&(c=M(o,a,l)),S(c,x)},d=function(h,x){for(let m=-1;m<=7;m+=1)if(!(h+m<=-1||s<=h+m))for(let g=-1;g<=7;g+=1)x+g<=-1||s<=x+g||(0<=m&&m<=6&&(g==0||g==6)||0<=g&&g<=6&&(m==0||m==6)||2<=m&&m<=4&&2<=g&&g<=4?i[h+m][x+g]=!0:i[h+m][x+g]=!1)},w=function(){let h=0,x=0;for(let m=0;m<8;m+=1){f(!0,m);let g=he.getLostPoint(u);(m==0||h>g)&&(h=g,x=m)}return x},C=function(){for(let h=8;h<s-8;h+=1)i[h][6]==null&&(i[h][6]=h%2==0);for(let h=8;h<s-8;h+=1)i[6][h]==null&&(i[6][h]=h%2==0)},B=function(){let h=he.getPatternPosition(o);for(let x=0;x<h.length;x+=1)for(let m=0;m<h.length;m+=1){let g=h[x],p=h[m];if(i[g][p]==null)for(let _=-2;_<=2;_+=1)for(let R=-2;R<=2;R+=1)_==-2||_==2||R==-2||R==2||_==0&&R==0?i[g+_][p+R]=!0:i[g+_][p+R]=!1}},b=function(h){let x=he.getBCHTypeNumber(o);for(let m=0;m<18;m+=1){let g=!h&&(x>>m&1)==1;i[Math.floor(m/3)][m%3+s-8-3]=g}for(let m=0;m<18;m+=1){let g=!h&&(x>>m&1)==1;i[m%3+s-8-3][Math.floor(m/3)]=g}},A=function(h,x){let m=a<<3|x,g=he.getBCHTypeInfo(m);for(let p=0;p<15;p+=1){let _=!h&&(g>>p&1)==1;p<6?i[p][8]=_:p<8?i[p+1][8]=_:i[s-15+p][8]=_}for(let p=0;p<15;p+=1){let _=!h&&(g>>p&1)==1;p<8?i[8][s-p-1]=_:p<9?i[8][15-p-1+1]=_:i[8][15-p-1]=_}i[s-8][8]=!h},S=function(h,x){let m=-1,g=s-1,p=7,_=0,R=he.getMaskFunction(x);for(let L=s-1;L>0;L-=2)for(L==6&&(L-=1);;){for(let N=0;N<2;N+=1)if(i[g][L-N]==null){let $=!1;_<h.length&&($=(h[_]>>>p&1)==1),R(g,L-N)&&($=!$),i[g][L-N]=$,p-=1,p==-1&&(_+=1,p=7)}if(g+=m,g<0||s<=g){g-=m,m=-m;break}}},v=function(h,x){let m=0,g=0,p=0,_=new Array(x.length),R=new Array(x.length);for(let T=0;T<x.length;T+=1){let k=x[T].dataCount,Y=x[T].totalCount-k;g=Math.max(g,k),p=Math.max(p,Y),_[T]=new Array(k);for(let V=0;V<_[T].length;V+=1)_[T][V]=255&h.getBuffer()[V+m];m+=k;let ie=he.getErrorCorrectPolynomial(Y),le=He(_[T],ie.getLength()-1).mod(ie);R[T]=new Array(ie.getLength()-1);for(let V=0;V<R[T].length;V+=1){let ye=V+le.getLength()-R[T].length;R[T][V]=ye>=0?le.getAt(ye):0}}let L=0;for(let T=0;T<x.length;T+=1)L+=x[T].totalCount;let N=new Array(L),$=0;for(let T=0;T<g;T+=1)for(let k=0;k<x.length;k+=1)T<_[k].length&&(N[$]=_[k][T],$+=1);for(let T=0;T<p;T+=1)for(let k=0;k<x.length;k+=1)T<R[k].length&&(N[$]=R[k][T],$+=1);return N},M=function(h,x,m){let g=Mr.getRSBlocks(h,x),p=kr();for(let R=0;R<m.length;R+=1){let L=m[R];p.put(L.getMode(),4),p.put(L.getLength(),he.getLengthInBits(L.getMode(),h)),L.write(p)}let _=0;for(let R=0;R<g.length;R+=1)_+=g[R].dataCount;if(p.getLengthInBits()>_*8)throw"code length overflow. ("+p.getLengthInBits()+">"+_*8+")";for(p.getLengthInBits()+4<=_*8&&p.put(0,4);p.getLengthInBits()%8!=0;)p.putBit(!1);for(;!(p.getLengthInBits()>=_*8||(p.put(236,8),p.getLengthInBits()>=_*8));)p.put(17,8);return v(p,g)};u.addData=function(h,x){x=x||"Byte";let m=null;switch(x){case"Numeric":m=Wn(h);break;case"Alphanumeric":m=Vn(h);break;case"Byte":m=Gn(h);break;case"Kanji":m=Qn(h);break;default:throw"mode:"+x}l.push(m),c=null},u.isDark=function(h,x){if(h<0||s<=h||x<0||s<=x)throw h+","+x;return i[h][x]},u.getModuleCount=function(){return s},u.make=function(){if(o<1){let h=1;for(;h<40;h++){let x=Mr.getRSBlocks(h,a),m=kr();for(let p=0;p<l.length;p++){let _=l[p];m.put(_.getMode(),4),m.put(_.getLength(),he.getLengthInBits(_.getMode(),h)),_.write(m)}let g=0;for(let p=0;p<x.length;p++)g+=x[p].dataCount;if(m.getLengthInBits()<=g*8)break}o=h}f(!1,w())},u.createTableTag=function(h,x){h=h||2,x=typeof x>"u"?h*4:x;let m="";m+='<table style="',m+=" border-width: 0px; border-style: none;",m+=" border-collapse: collapse;",m+=" padding: 0px; margin: "+x+"px;",m+='">',m+="<tbody>";for(let g=0;g<u.getModuleCount();g+=1){m+="<tr>";for(let p=0;p<u.getModuleCount();p+=1)m+='<td style="',m+=" border-width: 0px; border-style: none;",m+=" border-collapse: collapse;",m+=" padding: 0px; margin: 0px;",m+=" width: "+h+"px;",m+=" height: "+h+"px;",m+=" background-color: ",m+=u.isDark(g,p)?"#000000":"#ffffff",m+=";",m+='"/>';m+="</tr>"}return m+="</tbody>",m+="</table>",m},u.createSvgTag=function(h,x,m,g){let p={};typeof arguments[0]=="object"&&(p=arguments[0],h=p.cellSize,x=p.margin,m=p.alt,g=p.title),h=h||2,x=typeof x>"u"?h*4:x,m=typeof m=="string"?{text:m}:m||{},m.text=m.text||null,m.id=m.text?m.id||"qrcode-description":null,g=typeof g=="string"?{text:g}:g||{},g.text=g.text||null,g.id=g.text?g.id||"qrcode-title":null;let _=u.getModuleCount()*h+x*2,R,L,N,$,T="",k;for(k="l"+h+",0 0,"+h+" -"+h+",0 0,-"+h+"z ",T+='<svg version="1.1" xmlns="http://www.w3.org/2000/svg"',T+=p.scalable?"":' width="'+_+'px" height="'+_+'px"',T+=' viewBox="0 0 '+_+" "+_+'" ',T+=' preserveAspectRatio="xMinYMin meet"',T+=g.text||m.text?' role="img" aria-labelledby="'+Z([g.id,m.id].join(" ").trim())+'"':"",T+=">",T+=g.text?'<title id="'+Z(g.id)+'">'+Z(g.text)+"</title>":"",T+=m.text?'<description id="'+Z(m.id)+'">'+Z(m.text)+"</description>":"",T+='<rect width="100%" height="100%" fill="white" cx="0" cy="0"/>',T+='<path d="',N=0;N<u.getModuleCount();N+=1)for($=N*h+x,R=0;R<u.getModuleCount();R+=1)u.isDark(N,R)&&(L=R*h+x,T+="M"+L+","+$+k);return T+='" stroke="transparent" fill="black"/>',T+="</svg>",T},u.createDataURL=function(h,x){h=h||2,x=typeof x>"u"?h*4:x;let m=u.getModuleCount()*h+x*2,g=x,p=m-x;return to(m,m,function(_,R){if(g<=_&&_<p&&g<=R&&R<p){let L=Math.floor((_-g)/h),N=Math.floor((R-g)/h);return u.isDark(N,L)?0:1}else return 1})},u.createImgTag=function(h,x,m){h=h||2,x=typeof x>"u"?h*4:x;let g=u.getModuleCount()*h+x*2,p="";return p+="<img",p+=' src="',p+=u.createDataURL(h,x),p+='"',p+=' width="',p+=g,p+='"',p+=' height="',p+=g,p+='"',m&&(p+=' alt="',p+=Z(m),p+='"'),p+="/>",p};let Z=function(h){let x="";for(let m=0;m<h.length;m+=1){let g=h.charAt(m);switch(g){case"<":x+="&lt;";break;case">":x+="&gt;";break;case"&":x+="&amp;";break;case'"':x+="&quot;";break;default:x+=g;break}}return x},se=function(h){h=typeof h>"u"?2:h;let m=u.getModuleCount()*1+h*2,g=h,p=m-h,_,R,L,N,$,T={"\u2588\u2588":"\u2588","\u2588 ":"\u2580"," \u2588":"\u2584","  ":" "},k={"\u2588\u2588":"\u2580","\u2588 ":"\u2580"," \u2588":" ","  ":" "},Y="";for(_=0;_<m;_+=2){for(L=Math.floor((_-g)/1),N=Math.floor((_+1-g)/1),R=0;R<m;R+=1)$="\u2588",g<=R&&R<p&&g<=_&&_<p&&u.isDark(L,Math.floor((R-g)/1))&&($=" "),g<=R&&R<p&&g<=_+1&&_+1<p&&u.isDark(N,Math.floor((R-g)/1))?$+=" ":$+="\u2588",Y+=h<1&&_+1>=p?k[$]:T[$];Y+=`
`}return m%2&&h>0?Y.substring(0,Y.length-m-1)+Array(m+1).join("\u2580"):Y.substring(0,Y.length-1)};return u.createASCII=function(h,x){if(h=h||1,h<2)return se(x);h-=1,x=typeof x>"u"?h*2:x;let m=u.getModuleCount()*h+x*2,g=x,p=m-x,_,R,L,N,$=Array(h+1).join("\u2588\u2588"),T=Array(h+1).join("  "),k="",Y="";for(_=0;_<m;_+=1){for(L=Math.floor((_-g)/h),Y="",R=0;R<m;R+=1)N=1,g<=R&&R<p&&g<=_&&_<p&&u.isDark(L,Math.floor((R-g)/h))&&(N=0),Y+=N?$:T;for(L=0;L<h;L+=1)k+=Y+`
`}return k.substring(0,k.length-1)},u.renderTo2dContext=function(h,x){x=x||2;let m=u.getModuleCount();for(let g=0;g<m;g++)for(let p=0;p<m;p++)h.fillStyle=u.isDark(g,p)?"black":"white",h.fillRect(p*x,g*x,x,x)},u};Te.stringToBytes=function(e){let t=[];for(let r=0;r<e.length;r+=1){let n=e.charCodeAt(r);t.push(n&255)}return t};Te.createStringToBytes=function(e,t){let r=(function(){let o=Jn(e),a=function(){let c=o.read();if(c==-1)throw"eof";return c},i=0,s={};for(;;){let c=o.read();if(c==-1)break;let l=a(),u=a(),f=a(),d=String.fromCharCode(c<<8|l),w=u<<8|f;s[d]=w,i+=1}if(i!=t)throw i+" != "+t;return s})(),n=63;return function(o){let a=[];for(let i=0;i<o.length;i+=1){let s=o.charCodeAt(i);if(s<128)a.push(s);else{let c=r[o.charAt(i)];typeof c=="number"?(c&255)==c?a.push(c):(a.push(c>>>8),a.push(c&255)):a.push(n)}}return a}};var j={MODE_NUMBER:1,MODE_ALPHA_NUM:2,MODE_8BIT_BYTE:4,MODE_KANJI:8},De={L:1,M:0,Q:3,H:2},me={PATTERN000:0,PATTERN001:1,PATTERN010:2,PATTERN011:3,PATTERN100:4,PATTERN101:5,PATTERN110:6,PATTERN111:7},he=(function(){let e=[[],[6,18],[6,22],[6,26],[6,30],[6,34],[6,22,38],[6,24,42],[6,26,46],[6,28,50],[6,30,54],[6,32,58],[6,34,62],[6,26,46,66],[6,26,48,70],[6,26,50,74],[6,30,54,78],[6,30,56,82],[6,30,58,86],[6,34,62,90],[6,28,50,72,94],[6,26,50,74,98],[6,30,54,78,102],[6,28,54,80,106],[6,32,58,84,110],[6,30,58,86,114],[6,34,62,90,118],[6,26,50,74,98,122],[6,30,54,78,102,126],[6,26,52,78,104,130],[6,30,56,82,108,134],[6,34,60,86,112,138],[6,30,58,86,114,142],[6,34,62,90,118,146],[6,30,54,78,102,126,150],[6,24,50,76,102,128,154],[6,28,54,80,106,132,158],[6,32,58,84,110,136,162],[6,26,54,82,110,138,166],[6,30,58,86,114,142,170]],t=1335,r=7973,n=21522,o={},a=function(i){let s=0;for(;i!=0;)s+=1,i>>>=1;return s};return o.getBCHTypeInfo=function(i){let s=i<<10;for(;a(s)-a(t)>=0;)s^=t<<a(s)-a(t);return(i<<10|s)^n},o.getBCHTypeNumber=function(i){let s=i<<12;for(;a(s)-a(r)>=0;)s^=r<<a(s)-a(r);return i<<12|s},o.getPatternPosition=function(i){return e[i-1]},o.getMaskFunction=function(i){switch(i){case me.PATTERN000:return function(s,c){return(s+c)%2==0};case me.PATTERN001:return function(s,c){return s%2==0};case me.PATTERN010:return function(s,c){return c%3==0};case me.PATTERN011:return function(s,c){return(s+c)%3==0};case me.PATTERN100:return function(s,c){return(Math.floor(s/2)+Math.floor(c/3))%2==0};case me.PATTERN101:return function(s,c){return s*c%2+s*c%3==0};case me.PATTERN110:return function(s,c){return(s*c%2+s*c%3)%2==0};case me.PATTERN111:return function(s,c){return(s*c%3+(s+c)%2)%2==0};default:throw"bad maskPattern:"+i}},o.getErrorCorrectPolynomial=function(i){let s=He([1],0);for(let c=0;c<i;c+=1)s=s.multiply(He([1,pe.gexp(c)],0));return s},o.getLengthInBits=function(i,s){if(1<=s&&s<10)switch(i){case j.MODE_NUMBER:return 10;case j.MODE_ALPHA_NUM:return 9;case j.MODE_8BIT_BYTE:return 8;case j.MODE_KANJI:return 8;default:throw"mode:"+i}else if(s<27)switch(i){case j.MODE_NUMBER:return 12;case j.MODE_ALPHA_NUM:return 11;case j.MODE_8BIT_BYTE:return 16;case j.MODE_KANJI:return 10;default:throw"mode:"+i}else if(s<41)switch(i){case j.MODE_NUMBER:return 14;case j.MODE_ALPHA_NUM:return 13;case j.MODE_8BIT_BYTE:return 16;case j.MODE_KANJI:return 12;default:throw"mode:"+i}else throw"type:"+s},o.getLostPoint=function(i){let s=i.getModuleCount(),c=0;for(let f=0;f<s;f+=1)for(let d=0;d<s;d+=1){let w=0,C=i.isDark(f,d);for(let B=-1;B<=1;B+=1)if(!(f+B<0||s<=f+B))for(let b=-1;b<=1;b+=1)d+b<0||s<=d+b||B==0&&b==0||C==i.isDark(f+B,d+b)&&(w+=1);w>5&&(c+=3+w-5)}for(let f=0;f<s-1;f+=1)for(let d=0;d<s-1;d+=1){let w=0;i.isDark(f,d)&&(w+=1),i.isDark(f+1,d)&&(w+=1),i.isDark(f,d+1)&&(w+=1),i.isDark(f+1,d+1)&&(w+=1),(w==0||w==4)&&(c+=3)}for(let f=0;f<s;f+=1)for(let d=0;d<s-6;d+=1)i.isDark(f,d)&&!i.isDark(f,d+1)&&i.isDark(f,d+2)&&i.isDark(f,d+3)&&i.isDark(f,d+4)&&!i.isDark(f,d+5)&&i.isDark(f,d+6)&&(c+=40);for(let f=0;f<s;f+=1)for(let d=0;d<s-6;d+=1)i.isDark(d,f)&&!i.isDark(d+1,f)&&i.isDark(d+2,f)&&i.isDark(d+3,f)&&i.isDark(d+4,f)&&!i.isDark(d+5,f)&&i.isDark(d+6,f)&&(c+=40);let l=0;for(let f=0;f<s;f+=1)for(let d=0;d<s;d+=1)i.isDark(d,f)&&(l+=1);let u=Math.abs(100*l/s/s-50)/5;return c+=u*10,c},o})(),pe=(function(){let e=new Array(256),t=new Array(256);for(let n=0;n<8;n+=1)e[n]=1<<n;for(let n=8;n<256;n+=1)e[n]=e[n-4]^e[n-5]^e[n-6]^e[n-8];for(let n=0;n<255;n+=1)t[e[n]]=n;let r={};return r.glog=function(n){if(n<1)throw"glog("+n+")";return t[n]},r.gexp=function(n){for(;n<0;)n+=255;for(;n>=256;)n-=255;return e[n]},r})(),He=function(e,t){if(typeof e.length>"u")throw e.length+"/"+t;let r=(function(){let o=0;for(;o<e.length&&e[o]==0;)o+=1;let a=new Array(e.length-o+t);for(let i=0;i<e.length-o;i+=1)a[i]=e[i+o];return a})(),n={};return n.getAt=function(o){return r[o]},n.getLength=function(){return r.length},n.multiply=function(o){let a=new Array(n.getLength()+o.getLength()-1);for(let i=0;i<n.getLength();i+=1)for(let s=0;s<o.getLength();s+=1)a[i+s]^=pe.gexp(pe.glog(n.getAt(i))+pe.glog(o.getAt(s)));return He(a,0)},n.mod=function(o){if(n.getLength()-o.getLength()<0)return n;let a=pe.glog(n.getAt(0))-pe.glog(o.getAt(0)),i=new Array(n.getLength());for(let s=0;s<n.getLength();s+=1)i[s]=n.getAt(s);for(let s=0;s<o.getLength();s+=1)i[s]^=pe.gexp(pe.glog(o.getAt(s))+a);return He(i,0).mod(o)},n},Mr=(function(){let e=[[1,26,19],[1,26,16],[1,26,13],[1,26,9],[1,44,34],[1,44,28],[1,44,22],[1,44,16],[1,70,55],[1,70,44],[2,35,17],[2,35,13],[1,100,80],[2,50,32],[2,50,24],[4,25,9],[1,134,108],[2,67,43],[2,33,15,2,34,16],[2,33,11,2,34,12],[2,86,68],[4,43,27],[4,43,19],[4,43,15],[2,98,78],[4,49,31],[2,32,14,4,33,15],[4,39,13,1,40,14],[2,121,97],[2,60,38,2,61,39],[4,40,18,2,41,19],[4,40,14,2,41,15],[2,146,116],[3,58,36,2,59,37],[4,36,16,4,37,17],[4,36,12,4,37,13],[2,86,68,2,87,69],[4,69,43,1,70,44],[6,43,19,2,44,20],[6,43,15,2,44,16],[4,101,81],[1,80,50,4,81,51],[4,50,22,4,51,23],[3,36,12,8,37,13],[2,116,92,2,117,93],[6,58,36,2,59,37],[4,46,20,6,47,21],[7,42,14,4,43,15],[4,133,107],[8,59,37,1,60,38],[8,44,20,4,45,21],[12,33,11,4,34,12],[3,145,115,1,146,116],[4,64,40,5,65,41],[11,36,16,5,37,17],[11,36,12,5,37,13],[5,109,87,1,110,88],[5,65,41,5,66,42],[5,54,24,7,55,25],[11,36,12,7,37,13],[5,122,98,1,123,99],[7,73,45,3,74,46],[15,43,19,2,44,20],[3,45,15,13,46,16],[1,135,107,5,136,108],[10,74,46,1,75,47],[1,50,22,15,51,23],[2,42,14,17,43,15],[5,150,120,1,151,121],[9,69,43,4,70,44],[17,50,22,1,51,23],[2,42,14,19,43,15],[3,141,113,4,142,114],[3,70,44,11,71,45],[17,47,21,4,48,22],[9,39,13,16,40,14],[3,135,107,5,136,108],[3,67,41,13,68,42],[15,54,24,5,55,25],[15,43,15,10,44,16],[4,144,116,4,145,117],[17,68,42],[17,50,22,6,51,23],[19,46,16,6,47,17],[2,139,111,7,140,112],[17,74,46],[7,54,24,16,55,25],[34,37,13],[4,151,121,5,152,122],[4,75,47,14,76,48],[11,54,24,14,55,25],[16,45,15,14,46,16],[6,147,117,4,148,118],[6,73,45,14,74,46],[11,54,24,16,55,25],[30,46,16,2,47,17],[8,132,106,4,133,107],[8,75,47,13,76,48],[7,54,24,22,55,25],[22,45,15,13,46,16],[10,142,114,2,143,115],[19,74,46,4,75,47],[28,50,22,6,51,23],[33,46,16,4,47,17],[8,152,122,4,153,123],[22,73,45,3,74,46],[8,53,23,26,54,24],[12,45,15,28,46,16],[3,147,117,10,148,118],[3,73,45,23,74,46],[4,54,24,31,55,25],[11,45,15,31,46,16],[7,146,116,7,147,117],[21,73,45,7,74,46],[1,53,23,37,54,24],[19,45,15,26,46,16],[5,145,115,10,146,116],[19,75,47,10,76,48],[15,54,24,25,55,25],[23,45,15,25,46,16],[13,145,115,3,146,116],[2,74,46,29,75,47],[42,54,24,1,55,25],[23,45,15,28,46,16],[17,145,115],[10,74,46,23,75,47],[10,54,24,35,55,25],[19,45,15,35,46,16],[17,145,115,1,146,116],[14,74,46,21,75,47],[29,54,24,19,55,25],[11,45,15,46,46,16],[13,145,115,6,146,116],[14,74,46,23,75,47],[44,54,24,7,55,25],[59,46,16,1,47,17],[12,151,121,7,152,122],[12,75,47,26,76,48],[39,54,24,14,55,25],[22,45,15,41,46,16],[6,151,121,14,152,122],[6,75,47,34,76,48],[46,54,24,10,55,25],[2,45,15,64,46,16],[17,152,122,4,153,123],[29,74,46,14,75,47],[49,54,24,10,55,25],[24,45,15,46,46,16],[4,152,122,18,153,123],[13,74,46,32,75,47],[48,54,24,14,55,25],[42,45,15,32,46,16],[20,147,117,4,148,118],[40,75,47,7,76,48],[43,54,24,22,55,25],[10,45,15,67,46,16],[19,148,118,6,149,119],[18,75,47,31,76,48],[34,54,24,34,55,25],[20,45,15,61,46,16]],t=function(o,a){let i={};return i.totalCount=o,i.dataCount=a,i},r={},n=function(o,a){switch(a){case De.L:return e[(o-1)*4+0];case De.M:return e[(o-1)*4+1];case De.Q:return e[(o-1)*4+2];case De.H:return e[(o-1)*4+3];default:return}};return r.getRSBlocks=function(o,a){let i=n(o,a);if(typeof i>"u")throw"bad rs block @ typeNumber:"+o+"/errorCorrectionLevel:"+a;let s=i.length/3,c=[];for(let l=0;l<s;l+=1){let u=i[l*3+0],f=i[l*3+1],d=i[l*3+2];for(let w=0;w<u;w+=1)c.push(t(f,d))}return c},r})(),kr=function(){let e=[],t=0,r={};return r.getBuffer=function(){return e},r.getAt=function(n){let o=Math.floor(n/8);return(e[o]>>>7-n%8&1)==1},r.put=function(n,o){for(let a=0;a<o;a+=1)r.putBit((n>>>o-a-1&1)==1)},r.getLengthInBits=function(){return t},r.putBit=function(n){let o=Math.floor(t/8);e.length<=o&&e.push(0),n&&(e[o]|=128>>>t%8),t+=1},r},Wn=function(e){let t=j.MODE_NUMBER,r=e,n={};n.getMode=function(){return t},n.getLength=function(i){return r.length},n.write=function(i){let s=r,c=0;for(;c+2<s.length;)i.put(o(s.substring(c,c+3)),10),c+=3;c<s.length&&(s.length-c==1?i.put(o(s.substring(c,c+1)),4):s.length-c==2&&i.put(o(s.substring(c,c+2)),7))};let o=function(i){let s=0;for(let c=0;c<i.length;c+=1)s=s*10+a(i.charAt(c));return s},a=function(i){if("0"<=i&&i<="9")return i.charCodeAt(0)-48;throw"illegal char :"+i};return n},Vn=function(e){let t=j.MODE_ALPHA_NUM,r=e,n={};n.getMode=function(){return t},n.getLength=function(a){return r.length},n.write=function(a){let i=r,s=0;for(;s+1<i.length;)a.put(o(i.charAt(s))*45+o(i.charAt(s+1)),11),s+=2;s<i.length&&a.put(o(i.charAt(s)),6)};let o=function(a){if("0"<=a&&a<="9")return a.charCodeAt(0)-48;if("A"<=a&&a<="Z")return a.charCodeAt(0)-65+10;switch(a){case" ":return 36;case"$":return 37;case"%":return 38;case"*":return 39;case"+":return 40;case"-":return 41;case".":return 42;case"/":return 43;case":":return 44;default:throw"illegal char :"+a}};return n},Gn=function(e){let t=j.MODE_8BIT_BYTE,r=e,n=Te.stringToBytes(e),o={};return o.getMode=function(){return t},o.getLength=function(a){return n.length},o.write=function(a){for(let i=0;i<n.length;i+=1)a.put(n[i],8)},o},Qn=function(e){let t=j.MODE_KANJI,r=e,n=Te.stringToBytes;(function(i,s){let c=n(i);if(c.length!=2||(c[0]<<8|c[1])!=s)throw"sjis not supported."})("\u53CB",38726);let o=n(e),a={};return a.getMode=function(){return t},a.getLength=function(i){return~~(o.length/2)},a.write=function(i){let s=o,c=0;for(;c+1<s.length;){let l=(255&s[c])<<8|255&s[c+1];if(33088<=l&&l<=40956)l-=33088;else if(57408<=l&&l<=60351)l-=49472;else throw"illegal char at "+(c+1)+"/"+l;l=(l>>>8&255)*192+(l&255),i.put(l,13),c+=2}if(c<s.length)throw"illegal char at "+(c+1)},a},Nr=function(){let e=[],t={};return t.writeByte=function(r){e.push(r&255)},t.writeShort=function(r){t.writeByte(r),t.writeByte(r>>>8)},t.writeBytes=function(r,n,o){n=n||0,o=o||r.length;for(let a=0;a<o;a+=1)t.writeByte(r[a+n])},t.writeString=function(r){for(let n=0;n<r.length;n+=1)t.writeByte(r.charCodeAt(n))},t.toByteArray=function(){return e},t.toString=function(){let r="";r+="[";for(let n=0;n<e.length;n+=1)n>0&&(r+=","),r+=e[n];return r+="]",r},t},Zn=function(){let e=0,t=0,r=0,n="",o={},a=function(s){n+=String.fromCharCode(i(s&63))},i=function(s){if(s<0)throw"n:"+s;if(s<26)return 65+s;if(s<52)return 97+(s-26);if(s<62)return 48+(s-52);if(s==62)return 43;if(s==63)return 47;throw"n:"+s};return o.writeByte=function(s){for(e=e<<8|s&255,t+=8,r+=1;t>=6;)a(e>>>t-6),t-=6},o.flush=function(){if(t>0&&(a(e<<6-t),e=0,t=0),r%3!=0){let s=3-r%3;for(let c=0;c<s;c+=1)n+="="}},o.toString=function(){return n},o},Jn=function(e){let t=e,r=0,n=0,o=0,a={};a.read=function(){for(;o<8;){if(r>=t.length){if(o==0)return-1;throw"unexpected end of file./"+o}let c=t.charAt(r);if(r+=1,c=="=")return o=0,-1;if(c.match(/^\s$/))continue;n=n<<6|i(c.charCodeAt(0)),o+=6}let s=n>>>o-8&255;return o-=8,s};let i=function(s){if(65<=s&&s<=90)return s-65;if(97<=s&&s<=122)return s-97+26;if(48<=s&&s<=57)return s-48+52;if(s==43)return 62;if(s==47)return 63;throw"c:"+s};return a},eo=function(e,t){let r=e,n=t,o=new Array(e*t),a={};a.setPixel=function(l,u,f){o[u*r+l]=f},a.write=function(l){l.writeString("GIF87a"),l.writeShort(r),l.writeShort(n),l.writeByte(128),l.writeByte(0),l.writeByte(0),l.writeByte(0),l.writeByte(0),l.writeByte(0),l.writeByte(255),l.writeByte(255),l.writeByte(255),l.writeString(","),l.writeShort(0),l.writeShort(0),l.writeShort(r),l.writeShort(n),l.writeByte(0);let u=2,f=s(u);l.writeByte(u);let d=0;for(;f.length-d>255;)l.writeByte(255),l.writeBytes(f,d,255),d+=255;l.writeByte(f.length-d),l.writeBytes(f,d,f.length-d),l.writeByte(0),l.writeString(";")};let i=function(l){let u=l,f=0,d=0,w={};return w.write=function(C,B){if(C>>>B)throw"length over";for(;f+B>=8;)u.writeByte(255&(C<<f|d)),B-=8-f,C>>>=8-f,d=0,f=0;d=C<<f|d,f=f+B},w.flush=function(){f>0&&u.writeByte(d)},w},s=function(l){let u=1<<l,f=(1<<l)+1,d=l+1,w=c();for(let S=0;S<u;S+=1)w.add(String.fromCharCode(S));w.add(String.fromCharCode(u)),w.add(String.fromCharCode(f));let C=Nr(),B=i(C);B.write(u,d);let b=0,A=String.fromCharCode(o[b]);for(b+=1;b<o.length;){let S=String.fromCharCode(o[b]);b+=1,w.contains(A+S)?A=A+S:(B.write(w.indexOf(A),d),w.size()<4095&&(w.size()==1<<d&&(d+=1),w.add(A+S)),A=S)}return B.write(w.indexOf(A),d),B.write(f,d),B.flush(),C.toByteArray()},c=function(){let l={},u=0,f={};return f.add=function(d){if(f.contains(d))throw"dup key:"+d;l[d]=u,u+=1},f.size=function(){return u},f.indexOf=function(d){return l[d]},f.contains=function(d){return typeof l[d]<"u"},f};return a},to=function(e,t,r){let n=eo(e,t);for(let s=0;s<t;s+=1)for(let c=0;c<e;c+=1)n.setPixel(c,s,r(c,s));let o=Nr();n.write(o);let a=Zn(),i=o.toByteArray();for(let s=0;s<i.length;s+=1)a.writeByte(i[s]);return a.flush(),"data:image/gif;base64,"+a},Pr=Te,_a=Te.stringToBytes;var ro=[14,26,42,62,84,106,122,152,180,213];function no(e){let t=ro.findIndex(r=>e.length+3<=r);return t===-1?10:t+1}var Ue=new Map;function pt(e){let t=Ue.get(e);if(t)return t;let r=Pr(no(e),"M");r.addData(e),r.make();let n=r.getModuleCount(),o="";for(let i=0;i<n;i++){let s=0;for(;s<n;){if(!r.isDark(i,s)){s++;continue}let c=s;for(;s<n&&r.isDark(i,s);)s++;o+=`M${c} ${i}h${s-c}v1H${c}z`}}let a={size:n,path:o};if(Ue.size>400){let i=Ue.keys().next().value;i!==void 0&&Ue.delete(i)}return Ue.set(e,a),a}var ht="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";function oo(e=10){let t=Math.max(0,e|0);if(t===0)return"";let r="";if(typeof crypto<"u"&&typeof crypto.getRandomValues=="function"){let n=new Uint32Array(t);crypto.getRandomValues(n);for(let o=0;o<t;o++)r+=ht[n[o]%ht.length]}else for(let n=0;n<t;n++)r+=ht[Math.floor(Math.random()*ht.length)];return r}function gt(e,t,r=!1){return!r||t.toUpperCase()==="UNIQUE"?e:`${e}-${oo(10)}`}var ao=.35,so=/^#.+#$/,Dr=/\((?!\{[A-Za-z]\}\))[^)]*\)/g,Hr=/\[\[.*?\]\]|\[.*?\]|\{[A-Za-z0-9]\}|[^\s\[\]\{\}.,;:!?—•()]+|[.,;:!?—•()]+|\s+/g,Ut=/^\s*(\{[A-Za-z]\}|•|\[{1,2}(?:Completed|Accomplie|Completada|Vollbracht|Eseguita)\]{1,2})/i,$r=/^[.,;:!?—]+$/,io=/^[.!?]+$/;function Ye(e){return typeof e=="string"&&so.test(e.trim())}function qe(e){return e==null?"":String(e).trim().replace(/^#(.+)#$/,"$1")}function ae(e,t){if(e!=null&&e!==""){let r=Number(qe(e));if(Number.isFinite(r))return Math.round(r)}return t!=null&&Number.isFinite(Number(t))?Math.round(Number(t)):null}function Ur(e,t){if(we(e)!=="RARE")return{mainCost:!1,recallCost:!1,forest:!1,mountain:!1,ocean:!1};let r=(n,o,a)=>n?!0:!t||o===null?!1:o!==a;return{mainCost:r(Ye(e.displayCosts?.main),ae(e.displayCosts?.main,e.mainCost),t?ae(t.displayCosts?.main,t.mainCost):null),recallCost:r(Ye(e.displayCosts?.recall),ae(e.displayCosts?.recall,e.recallCost),t?ae(t.displayCosts?.recall,t.recallCost):null),forest:r(Ye(e.displayPowers?.forest),ae(e.displayPowers?.forest,e.forestPower),t?ae(t.displayPowers?.forest,t.forestPower):null),mountain:r(Ye(e.displayPowers?.mountain),ae(e.displayPowers?.mountain,e.mountainPower),t?ae(t.displayPowers?.mountain,t.mountainPower):null),ocean:r(Ye(e.displayPowers?.ocean),ae(e.displayPowers?.ocean,e.oceanPower),t?ae(t.displayPowers?.ocean,t.oceanPower):null)}}function Ir(e){return e?.trim()?e.split(/  |\r?\n/).map(t=>t.trim()).filter(t=>t.length>0):[]}function Yt(e){return e.trim()?e.replace(Dr,"").trim():""}function co(e){let t=[],r=0;for(let n of e.matchAll(Dr)){let o=n.index??0;o>r&&t.push({isReminder:!1,text:e.slice(r,o)}),t.push({isReminder:!0,text:n[0]}),r=o+n[0].length}return r<e.length&&t.push({isReminder:!1,text:e.slice(r)}),t}function Yr(e){return/^\s+$/.test(e)}function qr(e){return e.replace(/\u00a0/g," ").replace(/’/g,"'").toLowerCase()}function vr(e){return e.trim().replace(/^\[+|\]+$/g,"").toUpperCase()}function qt(e){if(!e.trim())return[];let t=[];for(let r of e.matchAll(Hr))Yr(r[0])||t.push(qr(r[0]));return t}function lo(e,t){let r=new Array(t.length+1).fill(0);for(let n=0;n<e.length;n++){let o=0;for(let a=0;a<t.length;a++){let i=r[a+1];r[a+1]=e[n]===t[a]?o+1:Math.max(r[a+1],r[a]),o=i}}return r[t.length]}function Or(e){let t=0;for(;t<e.length&&/\s/.test(e[t]);)t++;let r=e.length;for(;r>t&&/\s/.test(e[r-1]);)r--;return t>=r?e:`${e.slice(0,t)}#${e.slice(t,r)}#${e.slice(r)}`}function fo(e,t){if(!t.trim()||t.includes("#"))return t;let r=co(t);if(e===null)return r.map(b=>b.isReminder?b.text:Or(b.text)).join("");let n=qt(Yt(e)),o=[];for(let b=0;b<r.length;b++)if(!r[b].isReminder)for(let A of r[b].text.matchAll(Hr))o.push({segIndex:b,text:A[0],isSpace:Yr(A[0])});let a=[];for(let b=0;b<o.length;b++)o[b].isSpace||a.push(b);if(a.length===0)return t;if(n.length===0)return r.map(b=>b.isReminder?b.text:Or(b.text)).join("");let i=n.length,s=a.length,c=a.map(b=>qr(o[b].text)),l=Array.from({length:i+1},()=>new Array(s+1).fill(0));for(let b=i-1;b>=0;b--)for(let A=s-1;A>=0;A--)l[b][A]=n[b]===c[A]?l[b+1][A+1]+1:Math.max(l[b+1][A],l[b][A+1]);let u=new Array(o.length).fill(!1),f=0,d=0;for(;f<i&&d<s;)n[f]===c[d]?(u[a[d]]=!0,f++,d++):l[f+1][d]>=l[f][d+1]?f++:d++;let w=new Array(o.length).fill(!1);for(let b of a)w[b]=!u[b];for(let b=1;b<a.length-1;b++){let A=a[b],S=a[b-1],v=a[b+1];if(!w[A]&&w[S]&&w[v]&&o[A].segIndex===o[S].segIndex&&o[A].segIndex===o[v].segIndex){let M=o[A].text;(M.length<=3||$r.test(M))&&(w[A]=!0)}}if(a.length>1){let b=a[a.length-1],A=a[a.length-2];if(!w[b]&&w[A]&&o[b].segIndex===o[A].segIndex&&io.test(o[b].text)){let S=-1,v=!0;for(let M=0;M<a.length-1;M++)if(!w[a[M]]){if(M===0&&Ut.test(o[a[M]].text)){S=M;continue}if(M===1&&S===0&&$r.test(o[a[M]].text))continue;v=!1;break}v&&(w[b]=!0)}}for(let b=1;b<o.length-1;b++)o[b].isSpace&&w[b-1]&&w[b+1]&&o[b].segIndex===o[b-1].segIndex&&o[b].segIndex===o[b+1].segIndex&&(w[b]=!0);let C=[],B=0;for(let b=0;b<r.length;b++){if(r[b].isReminder){C.push(r[b].text);continue}let A=!1;for(;B<o.length&&o[B].segIndex===b;)w[B]&&!A?(C.push("#"),A=!0):!w[B]&&A&&(C.push("#"),A=!1),C.push(o[B].text),B++;A&&C.push("#")}return C.join("")}function Xt(e,t){if(!t?.trim())return t??"";if(t.includes("#"))return t;let r=Ir(e),n=Ir(t);if(n.length===0)return t;let o=r.map(Yt),a=n.map(Yt),i=o.map(qt),s=a.map(qt),c=new Set,l=new Map;for(let f=0;f<s.length;f++)for(let d=0;d<i.length;d++)if(!c.has(d)&&s[f].length===i[d].length&&s[f].every((w,C)=>w===i[d][C])){l.set(f,d),c.add(d);break}let u=[];for(let f=0;f<s.length;f++)if(!l.has(f))for(let d=0;d<i.length;d++){if(c.has(d))continue;let w=i[d].length+s[f].length;if(w===0)continue;let C=2*lo(i[d],s[f])/w;C>=ao&&u.push({ratio:C,ri:f,ci:d})}u.sort((f,d)=>d.ratio-f.ratio||f.ri-d.ri||f.ci-d.ci);for(let{ri:f,ci:d}of u)!l.has(f)&&!c.has(d)&&(l.set(f,d),c.add(d));for(let f=0;f<a.length;f++){if(l.has(f))continue;let d=Ut.exec(a[f]);if(!d)continue;let w=vr(d[1]);for(let C=0;C<o.length;C++){if(c.has(C))continue;let B=Ut.exec(o[C]);if(B&&vr(B[1])===w){l.set(f,C),c.add(C);break}}}return n.map((f,d)=>{let w=l.get(d);return fo(w!==void 0?r[w]:null,f)}).join(`
`)}var Ae={zoom:100,x:50,y:50,flipX:!1};var Xr="ac-card-renderer-styles",zr="ac-card-renderer-fonts",uo="/assets/card-renderer";function Wr(e){return(e&&e.trim()?e:uo).replace(/\/+$/,"")}function Xe(e){return e.replace(/[&<>"']/g,t=>{switch(t){case"&":return"&amp;";case"<":return"&lt;";case">":return"&gt;";case'"':return"&quot;";default:return"&#39;"}})}function G(e){return`${(e/U*100).toFixed(3)}cqw`}function wt(e){let t=Number.isFinite(e?.zoom)?Math.min(300,Math.max(100,Number(e.zoom))):Ae.zoom,r=Number.isFinite(e?.x)?Math.min(100,Math.max(0,Number(e.x))):Ae.x,n=Number.isFinite(e?.y)?Math.min(100,Math.max(0,Number(e.y))):Ae.y,o=!!e?.flipX;return{zoom:t,x:r,y:n,flipX:o}}function ze(e){let t=Wr(e);return`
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

.ac-card-effects .gold {
  color: #896728;
}

.ac-card-effects.is-dark-box .gold {
  color: #f6cc64;
}

.ac-card-effects .glyph {
  position: relative;
  top: -0.538cqw;
  margin-right: 0.06em;
  font-family: 'alteredicons', sans-serif;
  font-style: normal;
  font-weight: 400;
  line-height: 0;
}

.ac-card-effects .num {
  font-family: 'NotoSansSymbols-circled', 'HapticPro', sans-serif;
  font-size: 1.3em;
  font-style: normal;
  font-weight: 400;
  line-height: 0;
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
.ac-card-echo .gold { color: #f6cc64; }
.ac-card-echo .glyph {
  position: relative;
  top: -0.538cqw;
  margin-right: 0.06em;
  font-family: 'alteredicons', sans-serif;
  font-style: normal;
  font-weight: 400;
  line-height: 0;
}
.ac-card-echo .num {
  font-family: 'NotoSansSymbols-circled', 'HapticPro', sans-serif;
  font-size: 1.3em;
  font-style: normal;
  font-weight: 400;
  line-height: 0;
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
  top: 95.45%;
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

.ac-card-face.is-bravos .ac-card-foot {
  top: 95.6%;
}

.ac-card-pen {
  font-family: 'alteredicons', sans-serif;
  font-style: normal;
  font-weight: 400;
  line-height: 0;
}
`;function bt(e,t){let r=e??(typeof document<"u"?document:void 0);if(!r?.head)return;let n=r.getElementById(Xr);if(n)n.textContent!==be&&(n.textContent=be);else{let i=r.createElement("style");i.id=Xr,i.textContent=be,r.head.appendChild(i)}let o=ze(t),a=r.getElementById(zr);if(a)a.textContent!==o&&(a.textContent=o);else{let i=r.createElement("style");i.id=zr,i.textContent=o,r.head.appendChild(i)}}async function Vr(e){bt(void 0,e),!(typeof document>"u"||!("fonts"in document)||typeof document.fonts?.load!="function")&&await Promise.allSettled([document.fonts.load("400 24px HapticPro"),document.fonts.load("800 24px HapticPro"),document.fonts.load("italic 400 24px HapticPro"),document.fonts.load("24px alteredicons"),document.fonts.load("24px NotoSansSymbols-circled")])}function Gr(e){return e?typeof e=="string"?{url:e,revoke:!1}:typeof URL<"u"&&typeof URL.createObjectURL=="function"?{url:URL.createObjectURL(e),revoke:!0}:null:null}function mo(e,t,r){let n=0,o=null,a=!1,i=l=>{a||(a=!0,e.classList.remove("is-loading"),l===null?e.classList.add("is-broken"):e.classList.remove("is-broken"),r?.(l))},s=l=>{if(!a){if(l!==null&&e.naturalWidth>0&&typeof e.decode=="function"){e.decode().catch(()=>{}).finally(()=>i(l));return}i(l)}},c=()=>{if(n>=t.length){s(null);return}let l=t[n++];if(!l){c();return}o=l,e.src=l,e.complete&&e.naturalWidth>0&&s(o)};e.addEventListener("load",()=>s(o),{once:!0}),e.addEventListener("error",()=>{n<t.length?c():s(null)}),c()}function ho(e){let{size:t,path:r}=pt(e);return`<svg viewBox="0 0 ${t} ${t}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" aria-label="${Xe(e)}"><rect width="${t}" height="${t}" fill="#ffffff"/><path d="${r}" fill="#000000"/></svg>`}function po(e,t){let r=e.displayPowers?.[t];if(r!=null&&r!==""){let o=Number(qe(r));if(Number.isFinite(o))return Math.max(0,Math.round(o))}let n=t==="forest"?e.forestPower:t==="mountain"?e.mountainPower:e.oceanPower;return Number.isFinite(n)?Math.max(0,Math.round(Number(n))):0}var Kr={en:{forest:"Forest",mountain:"Mountain",ocean:"Ocean"},fr:{forest:"For\xEAt",mountain:"Montagne",ocean:"Oc\xE9an"},es:{forest:"Bosque",mountain:"Monta\xF1a",ocean:"Oc\xE9ano"},de:{forest:"Wald",mountain:"Gebirge",ocean:"Ozean"},it:{forest:"Foresta",mountain:"Montagna",ocean:"Oceano"}},jr={en:{main:"Hand cost",recall:"Reserve cost"},fr:{main:"Co\xFBt de main",recall:"Co\xFBt de r\xE9serve"},es:{main:"Coste de mano",recall:"Coste de reserva"},de:{main:"Handkosten",recall:"Reservekosten"},it:{main:"Costo di mano",recall:"Costo di riserva"}};function go(e){let t=(e.cardType?.reference??"").trim().toUpperCase();return t==="TOKEN_MANA"?!1:e.forestPower!=null||e.mountainPower!=null||e.oceanPower!=null||e.displayPowers?.forest!=null||e.displayPowers?.mountain!=null||e.displayPowers?.ocean!=null?!0:t==="TOKEN"?!1:e.mainCost!=null||e.recallCost!=null}function xo(e,t=!1){let r=e.length;return t?r>=32?30:r>=24?35:40:r>=34?26:r>=26?30:34}function wo(e){let t=e.length;return t>=42?21:t>=36?23:t>=31?25:28}var zt=78.2,xt=.48;function Kt(e,t,r,n,o=""){let a=Math.max(12,Math.floor(n/100*U/(t*xt))),i=Math.max(10,Math.floor(.64*U/(t*xt))),s=t*1.2/K*100,c=t*.22/K*100,l=r;if(e.forEach((u,f)=>{let d=u.reduce((C,B)=>C+(B.kind==="text"?B.text.length:2),0),w=Math.max(1,d);for(;w>0;){let C=l+s<=zt?a:i;w-=C,l+=s}f<e.length-1&&(l+=c)}),o){let u=t*.92,f=u*1.18/K*100,d=Math.max(12,Math.floor(n/100*U/(u*xt))),w=Math.max(10,Math.floor(.64*U/(u*xt)));e.length>0&&(l+=t*.85/K*100);let C=o.length;for(;C>0;){let B=l+f<=zt?d:w;C-=B,l+=f}}return l-r}function bo(e,t,r,n,o,a=""){let i=Math.max(0,n-r),s=Kt(e,t,r,o,a);if(s>=i)return 0;let c=r+(i-s)/2,l=Kt(e,t,c,o,a);return Math.max(0,Math.min(i-l,(i-l)/2))*(K/U)}function Co(e){let t=e.length;return t>=105?18:t>=75?20:22}function yo(e){let t=e.length;return t>=60?16:t>=50?18:20}function _o(e,t,r){let n=Gr(t.setLogoSource);if(n)return{sources:[n.url],isCustom:!0,revokeUrl:n.revoke?n.url:void 0};let o=fr(e.set,{cdnUrl:t.cdnUrl,communityCdnUrl:t.communityCdnUrl}),a=(e.set?.reference??_e(e.reference??"")).toUpperCase(),i=[];return o&&i.push(o),a&&Cr.has(a)&&i.push(`${r}/logos/${a}.svg`),i.push(`${r}/logos/Altered-Swirl.svg`),{sources:i,isCustom:!!o}}function Ce(e,t={},r){let n=r??document,o=Wr(t.assetsBaseUrl);bt(n,o);let a=oe(t.locale??e.forge?.lang),i=ut(e),s=we(e),c=Ur(e,t.commonCard),l=ve(e,a),u=Oe[l],f=dt(l),d=wt(t.bgTransform??e.artConfig??e.forge?.bgTransform),w=(e.set?.reference??_e(e.reference??"")).toUpperCase(),C=n.createElement("span");C.className="ac-card-face",u.blackBleed&&C.classList.add("is-black-bleed"),s==="UNIQUE"&&C.classList.add("is-unique"),i==="BR"&&C.classList.add("is-bravos"),u.category==="hero"&&C.classList.add("is-hero"),(u.category==="landpermanent"||u.category==="exppermanent"||u.category==="feat"||l==="tok_perm"||l==="tok_ne_perm")&&C.classList.add("is-permanent"),C.dataset.reference=e.reference??"",C.dataset.frameType=l,C.dataset.locale=a;let B=[],b=[],A=(y,E,F)=>{b.push(new Promise(I=>{mo(y,E,D=>{F?.(D),I()})}))},S=n.createElement("span");S.className="ac-card-art-stage";let v=n.createElement("span");v.className="ac-card-art-pan";let M=n.createElement("img");M.className="ac-card-art-img is-loading",M.alt=z(e.name,a),M.crossOrigin="anonymous",M.decoding="async",t.eager&&M.setAttribute("fetchpriority","high");let Z=d,se=!1,h=y=>{v.style.transformOrigin=`${y.x}% ${y.y}%`,v.style.transform=`scale(${y.zoom/100})`,M.style.objectPosition=`${y.flipX?100-y.x:y.x}% ${y.y}%`,M.style.transform=y.flipX?"scaleX(-1)":"none"},x=y=>{Z=wt(y),h(se?Ae:Z)};x(d);let m=`${o}/img/ALT_OFFICIAL_CARDBACK.png`,g=Gr(t.illustrationSource),p;g?(g.revoke&&B.push(g.url),p=g.url===m?[g.url]:[g.url,m]):(p=lt(e,f,{cdnUrl:t.cdnUrl,communityCdnUrl:t.communityCdnUrl,locale:a}),p.includes(m)||p.push(m)),A(M,p,y=>{let E=y===null||y===m;se=E,C.dataset.artStatus=E?"fallback":"loaded",C.classList.toggle("is-art-fallback",E),h(E?Ae:Z),t.onArtStatus?.(E?"fallback":"loaded")}),v.appendChild(M),S.appendChild(v),C.appendChild(S);let _=u.showBiomes&&go(e),R=_?mt.map(y=>po(e,y.key)):[];if(_){let y=Ar(R),E=n.createElement("span");E.className="ac-card-biome-badges",mt.forEach((F,I)=>{let D=y[I],H=n.createElement("img");H.className=`ac-card-biome-badge ac-card-biome-badge--${F.row}`,H.alt="",H.crossOrigin="anonymous",A(H,[`${o}/biomes/ALT_COMPONENT_${F.file}_${Br[D]}.svg`]),E.appendChild(H)}),C.appendChild(E)}let L=n.createElement("img");L.className="ac-card-frame-img",L.alt="",L.crossOrigin="anonymous",L.decoding="sync";let N=`${o}/${Tr(i,l)}`;if(A(L,[N]),C.appendChild(L),u.exaltedSpellPanel){let y=n.createElement("span");y.className="ac-card-exalted-panel";let E=Math.max(52,u.boxTop-.8);if(y.style.top=`${E.toFixed(2)}%`,u.hasEchoBox){let I=n.createElement("span");I.className="ac-card-exalted-echo-bar";let D=Math.max(1,93.9-E);I.style.height=`${((93.9-82)/D*100).toFixed(2)}%`,y.appendChild(I)}C.appendChild(y);let F=n.createElement("span");F.className="ac-card-exalted-qr-box",C.appendChild(F)}let $=jr[a]??jr.en,T=e.mainCost!==void 0&&e.mainCost!==null?String(e.mainCost):qe(e.displayCosts?.main);if(u.showMainCost&&T!==""){let y=n.createElement("span");y.className=c.mainCost?"ac-card-cost ac-card-cost--main is-rare-diff":"ac-card-cost ac-card-cost--main",y.setAttribute("aria-label",`${$.main} ${T}`),y.textContent=T,C.appendChild(y)}let k=e.recallCost!==void 0&&e.recallCost!==null?String(e.recallCost):qe(e.displayCosts?.recall);if(u.showRecallCost&&k!==""){let y=n.createElement("span");y.className=c.recallCost?"ac-card-cost ac-card-cost--recall is-rare-diff":"ac-card-cost ac-card-cost--recall",y.setAttribute("aria-label",`${$.recall} ${k}`),y.textContent=k,C.appendChild(y)}let Y=z(e.name,a),ie=n.createElement("span");ie.className="ac-card-title",ie.style.top=`${u.cardNameY}%`,ie.style.fontSize=G(xo(Y,u.category==="hero")),ie.textContent=Y,C.appendChild(ie);let Ve=Lr(e,a);if(Ve){let y=n.createElement("span");y.className="ac-card-type",y.style.top=`calc(${u.cardTypeY}% + 0.04em)`,y.style.fontSize=G(wo(Ve)),y.textContent=Ve,C.appendChild(y)}if(_){let y=Kr[a]??Kr.en,E=n.createElement("span");E.className="ac-card-biomes",E.setAttribute("role","list"),mt.forEach((F,I)=>{let D=n.createElement("span");D.className=c[F.key]?`ac-card-biome-row ac-card-biome-row--${F.row} is-rare-diff`:`ac-card-biome-row ac-card-biome-row--${F.row}`,D.setAttribute("role","listitem"),D.setAttribute("aria-label",`${y[F.key]} ${R[I]}`),D.textContent=String(R[I]),E.appendChild(D)}),C.appendChild(E)}if(u.showHeroStats){let y=n.createElement("span");y.className="ac-card-hero-stats";let E=e.reserve,F=typeof E=="number"&&Number.isFinite(E)&&E>0?Math.min(8,Math.round(E)):2,I=e.permanent,D=br.test(e.reference??"")?3:2,H=typeof I=="number"&&Number.isFinite(I)&&I>0?Math.min(8,Math.round(I)):D,q=_r(a),X=n.createElement("span");X.className="ac-card-hero-slot-group ac-card-hero-slot-group--reserve",X.innerHTML=`<span class="ac-card-hero-slot-label">${Xe(q.reserve)}</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(F)}</span>`;let te=n.createElement("span");te.className="ac-card-hero-slot-group ac-card-hero-slot-group--landmarks",te.innerHTML=`<span class="ac-card-hero-slot-label">${Xe(q.landmarks)}</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(H)}</span>`,y.appendChild(X),y.appendChild(te),C.appendChild(y)}if(u.permanentTextY!=null&&u.permanentReminderKind){let y=yr(u.permanentReminderKind,a),E=n.createElement("span");E.className="ac-card-perm-reminder",E.style.top=`${u.permanentTextY}%`,E.style.color=u.permanentTextColor??"#000000",E.style.fontSize=G(Co(y)),E.textContent=y,C.appendChild(E)}let le=z(e.mainEffect,a),V=Ie(e.echoEffect,a),ye=t.commonCard?z(t.commonCard.mainEffect,a):"",At=t.commonCard?Ie(t.commonCard.echoEffect,a):"";if(u.category==="feat"){if(!V.trim()){let y=$e(le);y.completed&&(le=y.main,V=y.completed)}if(t.commonCard&&!At.trim()){let y=$e(ye);y.completed&&(ye=y.main,At=y.completed)}}s==="RARE"&&t.commonCard&&(le=Xt(ye,le),V=Xt(At,V));let J=Ee(le),Ge=Ee(V),Qe=z(e.flavorText,a).trim(),Bt=Qe.length>0&&u.category!=="hero"&&u.category!=="token",P=null,O=null,fe=0,Ze=!1;if(J.length>0||Bt){let y=Dt(J);fe=J.length>0?dr(y,J.length,u.maxEffectPx??31,!!u.compactNarrow):Math.min(u.maxEffectPx??31,28);let E=u.effectsX===7?86:85,F=u.effectsX===7?65.5:64.5,I=u.compactNarrow&&!u.hasEchoBox?F:E;Ze=u.hasEchoBox||!!u.compactNarrow,P=n.createElement("span");let D=u.effectsColor.trim().toUpperCase()==="#FFFFFF";P.className=["ac-card-effects",Ze&&"is-flex",D&&"is-dark-box"].filter(Boolean).join(" "),P.style.left=`${u.effectsX}%`,P.style.width=`${I}%`,P.style.top=`${u.boxTop}%`,P.style.bottom=`${(100-u.boxBottom).toFixed(2)}%`,P.style.color=u.effectsColor,P.style.fontSize=G(fe);let H=Math.max(0,u.boxBottom-u.boxTop),q=Bt&&(J.length===0||Kt(J,fe,u.boxTop,I,Qe)<=H-1.5),X=Bt?`<span class="ac-card-flavor${q?"":" is-hidden"}">${J.length>0?'<span class="ac-card-flavor-rule" aria-hidden="true"></span>':""}<span class="ac-card-flavor-text">${Xe(Qe)}</span></span>`:"";if(Ze)P.innerHTML=ft(J)+X;else{let te=Math.max(0,zt-u.boxTop)*(K/U),st=te>0?`${te.toFixed(2)}cqw`:"0",ce=bo(J,fe,u.boxTop,u.boxBottom,E,q?Qe:""),xe=`<span class="ac-card-qr-spacer-top" style="height:${st}"></span><span class="ac-card-qr-spacer"></span><span class="ac-card-vpad" style="height:${ce.toFixed(3)}cqw"></span>`;P.innerHTML=xe+ft(J)+X}O=P.querySelector(".ac-card-flavor"),C.appendChild(P)}let ne=null,Je=0;u.hasEchoBox&&Ge.length>0&&(Je=mr(Dt(Ge),Ge.length),ne=n.createElement("span"),ne.className="ac-card-echo",ne.style.fontSize=G(Je),ne.innerHTML=`<span class="ac-card-echo-inner">${ft(Ge)}</span>`,C.appendChild(ne));let Tn=gt(e.reference??"",s,t.qrNonce??!1),Ft=n.createElement("span");Ft.className="ac-card-qr",Ft.innerHTML=ho(Tn),C.appendChild(Ft);let et=n.createElement("span");et.className="ac-card-qr-logo",et.setAttribute("aria-hidden","true");let tt=n.createElement("img");if(tt.alt="",tt.crossOrigin="anonymous",A(tt,[`${o}/logos/Altered-Swirl.svg`]),et.appendChild(tt),C.appendChild(et),!(u.bakedFugueLogo&&w==="FUGUE"&&!t.setLogoSource&&!e.set?.hasLogo)){let y=_o(e,t,o);y.revokeUrl&&B.push(y.revokeUrl);let E=n.createElement("img");E.className="ac-card-set-logo"+(y.isCustom?" is-custom":""),E.alt=e.set?.reference??_e(e.reference??""),E.crossOrigin="anonymous",A(E,y.sources),C.appendChild(E)}let Lt=Fr(e,a),rt=Sr(e),nt=t.footerCredit??"Altered Fan Content",An=rt?`${Lt} \xB7  X ${rt} \xB7 ${nt}`:`${Lt} \xB7 ${nt}`,ue=n.createElement("span");ue.className="ac-card-foot",ue.style.fontSize=G(yo(An));let St=n.createElement("span");if(St.className="ac-card-collector",St.textContent=Lt,ue.appendChild(St),rt){ue.appendChild(n.createTextNode(" \xB7  "));let y=n.createElement("span");y.className="ac-card-artist",y.innerHTML=`<span class="ac-card-pen" aria-hidden="true">${ur}</span> ${Xe(rt)}`,ue.appendChild(y)}if(nt){ue.appendChild(n.createTextNode(" \xB7 "));let y=n.createElement("span");y.className="ac-card-credit",y.textContent=nt,ue.appendChild(y)}C.appendChild(ue);let Mt=!1,kt=!1,ge=0,ot=()=>{if(Mt||kt)return;let y=C.clientWidth;if(y){kt=!0;try{if(P&&fe>0){let E=P.clientHeight;if(E>0){let F=fe;P.style.fontSize=G(F);let I=Math.max(1,.6/100*y),D=Math.max(2,1.1/100*y);if(Ze){for(O&&O.classList.add("is-hidden");F>13&&P.scrollHeight>E+1;)F-=1,P.style.fontSize=G(F);if(O&&(J.length===0||F===fe)){O.classList.remove("is-hidden");let q=Array.from(P.querySelectorAll(".ac-card-line"))[0]??O,X=Math.max(0,O.offsetTop+O.offsetHeight-q.offsetTop);if(P.scrollHeight>E+1||X>0&&X>E-D)if(J.length===0)for(;F>14&&(P.scrollHeight>E+1||O.offsetHeight>E-I);)F-=1,P.style.fontSize=G(F);else O.classList.add("is-hidden")}}else{let H=P.querySelector(".ac-card-vpad"),q=Array.from(P.querySelectorAll(".ac-card-line"));if(H&&(q.length>0||O)){let X=ce=>{let xe=q[0]??(ce?O:null),de=ce&&O?O:q[q.length-1];return!xe||!de?0:Math.max(0,de.offsetTop+de.offsetHeight-xe.offsetTop)};if(O&&O.classList.add("is-hidden"),H.style.height="0px",q.length>0)for(;F>13&&X(!1)>E-I;)F-=1,P.style.fontSize=G(F);let te=!1;if(O&&(q.length===0||F===fe))if(O.classList.remove("is-hidden"),q.length===0){for(;F>14&&X(!0)>E-I;)F-=1,P.style.fontSize=G(F);te=!0}else X(!0)<=E-D?te=!0:O.classList.add("is-hidden");let st=ce=>{let xe=.0015*y;H.style.height="0px";let de=X(ce),ee=Math.max(0,Math.min(E-de,(E-de)/2+xe));for(let sr=0;sr<5;sr++){H.style.height=`${ee.toFixed(1)}px`;let ke=X(ce),it=Math.max(0,Math.min(E-ke,(E-ke)/2+xe));if(Math.abs(it-ee)<.8){ee=it;break}ke>E?ee=Math.max(0,ee/2):Math.abs(ke-de)<1?ee=it:ee=(ee+it)/2,de=ke}H.style.height=`${ee.toFixed(1)}px`;let Pt=X(ce);return ce&&q.length>0&&Pt>E-I?!1:(ee+Pt>E&&(ee=Math.max(0,E-Pt)),H.style.height=`${(ee/y*100).toFixed(3)}cqw`,!0)};!st(te)&&O&&(O.classList.add("is-hidden"),st(!1))}}}}if(ne&&Je>0){let E=ne.clientHeight;if(E>0){let F=Je;for(ne.style.fontSize=G(F);F>10&&ne.scrollHeight>E+1;)F-=1,ne.style.fontSize=G(F)}}}finally{kt=!1}}},Nt=()=>{Mt||(typeof requestAnimationFrame=="function"?(ge&&cancelAnimationFrame(ge),ge=requestAnimationFrame(()=>{ge=0,ot()})):ot())},at;typeof ResizeObserver<"u"&&(at=new ResizeObserver(()=>Nt()),at.observe(C)),"fonts"in n&&n.fonts?.ready&&n.fonts.ready.then(()=>Nt()),Nt();let Bn=Promise.allSettled(b).then(()=>{ot(),C.dataset.ready="true",t.onReady?.()});return{element:C,ready:Bn,updateBgTransform:x,relayout:ot,cleanup:()=>{Mt=!0,ge&&typeof cancelAnimationFrame=="function"&&(cancelAnimationFrame(ge),ge=0),at?.disconnect(),at=void 0;for(let y of B)try{URL.revokeObjectURL(y)}catch{}}}}function Qr(e,t){if(e.match(/^[a-z]+:\/\//i))return e;if(e.match(/^\/\//))return window.location.protocol+e;if(e.match(/^[a-z]+:/i))return e;let r=document.implementation.createHTMLDocument(),n=r.createElement("base"),o=r.createElement("a");return r.head.appendChild(n),r.body.appendChild(o),t&&(n.href=t),o.href=e,o.href}var Zr=(()=>{let e=0,t=()=>`0000${(Math.random()*36**4<<0).toString(36)}`.slice(-4);return()=>(e+=1,`u${t()}${e}`)})();function re(e){let t=[];for(let r=0,n=e.length;r<n;r++)t.push(e[r]);return t}var Be=null;function yt(e={}){return Be||(e.includeStyleProperties?(Be=e.includeStyleProperties,Be):(Be=re(window.getComputedStyle(document.documentElement)),Be))}function Ct(e,t){let n=(e.ownerDocument.defaultView||window).getComputedStyle(e).getPropertyValue(t);return n?parseFloat(n.replace("px","")):0}function Eo(e){let t=Ct(e,"border-left-width"),r=Ct(e,"border-right-width");return e.clientWidth+t+r}function Ro(e){let t=Ct(e,"border-top-width"),r=Ct(e,"border-bottom-width");return e.clientHeight+t+r}function jt(e,t={}){let r=t.width||Eo(e),n=t.height||Ro(e);return{width:r,height:n}}function Jr(){let e,t;try{t=process}catch{}let r=t&&t.env?t.env.devicePixelRatio:null;return r&&(e=parseInt(r,10),Number.isNaN(e)&&(e=1)),e||window.devicePixelRatio||1}var Q=16384;function en(e){(e.width>Q||e.height>Q)&&(e.width>Q&&e.height>Q?e.width>e.height?(e.height*=Q/e.width,e.width=Q):(e.width*=Q/e.height,e.height=Q):e.width>Q?(e.height*=Q/e.width,e.width=Q):(e.width*=Q/e.height,e.height=Q))}function Fe(e){return new Promise((t,r)=>{let n=new Image;n.onload=()=>{n.decode().then(()=>{requestAnimationFrame(()=>t(n))})},n.onerror=r,n.crossOrigin="anonymous",n.decoding="async",n.src=e})}async function To(e){return Promise.resolve().then(()=>new XMLSerializer().serializeToString(e)).then(encodeURIComponent).then(t=>`data:image/svg+xml;charset=utf-8,${t}`)}async function tn(e,t,r){let n="http://www.w3.org/2000/svg",o=document.createElementNS(n,"svg"),a=document.createElementNS(n,"foreignObject");return o.setAttribute("width",`${t}`),o.setAttribute("height",`${r}`),o.setAttribute("viewBox",`0 0 ${t} ${r}`),a.setAttribute("width","100%"),a.setAttribute("height","100%"),a.setAttribute("x","0"),a.setAttribute("y","0"),a.setAttribute("externalResourcesRequired","true"),o.appendChild(a),a.appendChild(e),To(o)}var W=(e,t)=>{if(e instanceof t)return!0;let r=Object.getPrototypeOf(e);return r===null?!1:r.constructor.name===t.name||W(r,t)};function Ao(e){let t=e.getPropertyValue("content");return`${e.cssText} content: '${t.replace(/'|"/g,"")}';`}function Bo(e,t){return yt(t).map(r=>{let n=e.getPropertyValue(r),o=e.getPropertyPriority(r);return`${r}: ${n}${o?" !important":""};`}).join(" ")}function Fo(e,t,r,n){let o=`.${e}:${t}`,a=r.cssText?Ao(r):Bo(r,n);return document.createTextNode(`${o}{${a}}`)}function rn(e,t,r,n){let o=window.getComputedStyle(e,r),a=o.getPropertyValue("content");if(a===""||a==="none")return;let i=Zr();try{t.className=`${t.className} ${i}`}catch{return}let s=document.createElement("style");s.appendChild(Fo(i,r,o,n)),t.appendChild(s)}function nn(e,t,r){rn(e,t,":before",r),rn(e,t,":after",r)}var on="application/font-woff",an="image/jpeg",Lo={woff:on,woff2:on,ttf:"application/font-truetype",eot:"application/vnd.ms-fontobject",png:"image/png",jpg:an,jpeg:an,gif:"image/gif",tiff:"image/tiff",svg:"image/svg+xml",webp:"image/webp"};function So(e){let t=/\.([^./]*?)$/g.exec(e);return t?t[1]:""}function Le(e){let t=So(e).toLowerCase();return Lo[t]||""}function Mo(e){return e.split(/,/)[1]}function Ke(e){return e.search(/^(data:)/)!==-1}function Vt(e,t){return`data:${t};base64,${e}`}async function Gt(e,t,r){let n=await fetch(e,t);if(n.status===404)throw new Error(`Resource "${n.url}" not found`);let o=await n.blob();return new Promise((a,i)=>{let s=new FileReader;s.onerror=i,s.onloadend=()=>{try{a(r({res:n,result:s.result}))}catch(c){i(c)}},s.readAsDataURL(o)})}var Wt={};function ko(e,t,r){let n=e.replace(/\?.*/,"");return r&&(n=e),/ttf|otf|eot|woff2?/i.test(n)&&(n=n.replace(/.*\//,"")),t?`[${t}]${n}`:n}async function Se(e,t,r){let n=ko(e,t,r.includeQueryParams);if(Wt[n]!=null)return Wt[n];r.cacheBust&&(e+=(/\?/.test(e)?"&":"?")+new Date().getTime());let o;try{let a=await Gt(e,r.fetchRequestInit,({res:i,result:s})=>(t||(t=i.headers.get("Content-Type")||""),Mo(s)));o=Vt(a,t)}catch(a){o=r.imagePlaceholder||"";let i=`Failed to fetch resource: ${e}`;a&&(i=typeof a=="string"?a:a.message),i&&console.warn(i)}return Wt[n]=o,o}async function No(e){let t=e.toDataURL();return t==="data:,"?e.cloneNode(!1):Fe(t)}async function Po(e,t){if(e.currentSrc){let a=document.createElement("canvas"),i=a.getContext("2d");a.width=e.clientWidth,a.height=e.clientHeight,i?.drawImage(e,0,0,a.width,a.height);let s=a.toDataURL();return Fe(s)}let r=e.poster,n=Le(r),o=await Se(r,n,t);return Fe(o)}async function $o(e,t){var r;try{if(!((r=e?.contentDocument)===null||r===void 0)&&r.body)return await je(e.contentDocument.body,t,!0)}catch{}return e.cloneNode(!1)}async function Io(e,t){return W(e,HTMLCanvasElement)?No(e):W(e,HTMLVideoElement)?Po(e,t):W(e,HTMLIFrameElement)?$o(e,t):e.cloneNode(sn(e))}var vo=e=>e.tagName!=null&&e.tagName.toUpperCase()==="SLOT",sn=e=>e.tagName!=null&&e.tagName.toUpperCase()==="SVG";async function Oo(e,t,r){var n,o;if(sn(t))return t;let a=[];return vo(e)&&e.assignedNodes?a=re(e.assignedNodes()):W(e,HTMLIFrameElement)&&(!((n=e.contentDocument)===null||n===void 0)&&n.body)?a=re(e.contentDocument.body.childNodes):a=re(((o=e.shadowRoot)!==null&&o!==void 0?o:e).childNodes),a.length===0||W(e,HTMLVideoElement)||await a.reduce((i,s)=>i.then(()=>je(s,r)).then(c=>{c&&t.appendChild(c)}),Promise.resolve()),t}function Do(e,t,r){let n=t.style;if(!n)return;let o=window.getComputedStyle(e);o.cssText?(n.cssText=o.cssText,n.transformOrigin=o.transformOrigin):yt(r).forEach(a=>{let i=o.getPropertyValue(a);a==="font-size"&&i.endsWith("px")&&(i=`${Math.floor(parseFloat(i.substring(0,i.length-2)))-.1}px`),W(e,HTMLIFrameElement)&&a==="display"&&i==="inline"&&(i="block"),a==="d"&&t.getAttribute("d")&&(i=`path(${t.getAttribute("d")})`),n.setProperty(a,i,o.getPropertyPriority(a))})}function Ho(e,t){W(e,HTMLTextAreaElement)&&(t.innerHTML=e.value),W(e,HTMLInputElement)&&t.setAttribute("value",e.value)}function Uo(e,t){if(W(e,HTMLSelectElement)){let n=Array.from(t.children).find(o=>e.value===o.getAttribute("value"));n&&n.setAttribute("selected","")}}function Yo(e,t,r){return W(t,Element)&&(Do(e,t,r),nn(e,t,r),Ho(e,t),Uo(e,t)),t}async function qo(e,t){let r=e.querySelectorAll?e.querySelectorAll("use"):[];if(r.length===0)return e;let n={};for(let a=0;a<r.length;a++){let s=r[a].getAttribute("xlink:href");if(s){let c=e.querySelector(s),l=document.querySelector(s);!c&&l&&!n[s]&&(n[s]=await je(l,t,!0))}}let o=Object.values(n);if(o.length){let a="http://www.w3.org/1999/xhtml",i=document.createElementNS(a,"svg");i.setAttribute("xmlns",a),i.style.position="absolute",i.style.width="0",i.style.height="0",i.style.overflow="hidden",i.style.display="none";let s=document.createElementNS(a,"defs");i.appendChild(s);for(let c=0;c<o.length;c++)s.appendChild(o[c]);e.appendChild(i)}return e}async function je(e,t,r){return!r&&t.filter&&!t.filter(e)?null:Promise.resolve(e).then(n=>Io(n,t)).then(n=>Oo(e,n,t)).then(n=>Yo(e,n,t)).then(n=>qo(n,t))}var cn=/url\((['"]?)([^'"]+?)\1\)/g,Xo=/url\([^)]+\)\s*format\((["']?)([^"']+)\1\)/g,zo=/src:\s*(?:url\([^)]+\)\s*format\([^)]+\)[,;]\s*)+/g;function Ko(e){let t=e.replace(/([.*+?^${}()|\[\]\/\\])/g,"\\$1");return new RegExp(`(url\\(['"]?)(${t})(['"]?\\))`,"g")}function jo(e){let t=[];return e.replace(cn,(r,n,o)=>(t.push(o),r)),t.filter(r=>!Ke(r))}async function Wo(e,t,r,n,o){try{let a=r?Qr(t,r):t,i=Le(t),s;if(o){let c=await o(a);s=Vt(c,i)}else s=await Se(a,i,n);return e.replace(Ko(t),`$1${s}$3`)}catch{}return e}function Vo(e,{preferredFontFormat:t}){return t?e.replace(zo,r=>{for(;;){let[n,,o]=Xo.exec(r)||[];if(!o)return"";if(o===t)return`src: ${n};`}}):e}function Qt(e){return e.search(cn)!==-1}async function _t(e,t,r){if(!Qt(e))return e;let n=Vo(e,r);return jo(n).reduce((a,i)=>a.then(s=>Wo(s,i,t,r)),Promise.resolve(n))}async function Me(e,t,r){var n;let o=(n=t.style)===null||n===void 0?void 0:n.getPropertyValue(e);if(o){let a=await _t(o,null,r);return t.style.setProperty(e,a,t.style.getPropertyPriority(e)),!0}return!1}async function Go(e,t){await Me("background",e,t)||await Me("background-image",e,t),await Me("mask",e,t)||await Me("-webkit-mask",e,t)||await Me("mask-image",e,t)||await Me("-webkit-mask-image",e,t)}async function Qo(e,t){let r=W(e,HTMLImageElement);if(!(r&&!Ke(e.src))&&!(W(e,SVGImageElement)&&!Ke(e.href.baseVal)))return;let n=r?e.src:e.href.baseVal,o=await Se(n,Le(n),t);await new Promise((a,i)=>{e.onload=a,e.onerror=t.onImageErrorHandler?(...c)=>{try{a(t.onImageErrorHandler(...c))}catch(l){i(l)}}:i;let s=e;s.decode&&(s.decode=a),s.loading==="lazy"&&(s.loading="eager"),r?(e.srcset="",e.src=o):e.href.baseVal=o})}async function Zo(e,t){let n=re(e.childNodes).map(o=>Zt(o,t));await Promise.all(n).then(()=>e)}async function Zt(e,t){W(e,Element)&&(await Go(e,t),await Qo(e,t),await Zo(e,t))}function ln(e,t){let{style:r}=e;t.backgroundColor&&(r.backgroundColor=t.backgroundColor),t.width&&(r.width=`${t.width}px`),t.height&&(r.height=`${t.height}px`);let n=t.style;return n!=null&&Object.keys(n).forEach(o=>{r[o]=n[o]}),e}var fn={};async function un(e){let t=fn[e];if(t!=null)return t;let n=await(await fetch(e)).text();return t={url:e,cssText:n},fn[e]=t,t}async function dn(e,t){let r=e.cssText,n=/url\(["']?([^"')]+)["']?\)/g,a=(r.match(/url\([^)]+\)/g)||[]).map(async i=>{let s=i.replace(n,"$1");return s.startsWith("https://")||(s=new URL(s,e.url).href),Gt(s,t.fetchRequestInit,({result:c})=>(r=r.replace(i,`url(${c})`),[i,c]))});return Promise.all(a).then(()=>r)}function mn(e){if(e==null)return[];let t=[],r=/(\/\*[\s\S]*?\*\/)/gi,n=e.replace(r,""),o=new RegExp("((@.*?keyframes [\\s\\S]*?){([\\s\\S]*?}\\s*?)})","gi");for(;;){let c=o.exec(n);if(c===null)break;t.push(c[0])}n=n.replace(o,"");let a=/@import[\s\S]*?url\([^)]*\)[\s\S]*?;/gi,i="((\\s*?(?:\\/\\*[\\s\\S]*?\\*\\/)?\\s*?@media[\\s\\S]*?){([\\s\\S]*?)}\\s*?})|(([\\s\\S]*?){([\\s\\S]*?)})",s=new RegExp(i,"gi");for(;;){let c=a.exec(n);if(c===null){if(c=s.exec(n),c===null)break;a.lastIndex=s.lastIndex}else s.lastIndex=a.lastIndex;t.push(c[0])}return t}async function Jo(e,t){let r=[],n=[];return e.forEach(o=>{if("cssRules"in o)try{re(o.cssRules||[]).forEach((a,i)=>{if(a.type===CSSRule.IMPORT_RULE){let s=i+1,c=a.href,l=un(c).then(u=>dn(u,t)).then(u=>mn(u).forEach(f=>{try{o.insertRule(f,f.startsWith("@import")?s+=1:o.cssRules.length)}catch(d){console.error("Error inserting rule from remote css",{rule:f,error:d})}})).catch(u=>{console.error("Error loading remote css",u.toString())});n.push(l)}})}catch(a){let i=e.find(s=>s.href==null)||document.styleSheets[0];o.href!=null&&n.push(un(o.href).then(s=>dn(s,t)).then(s=>mn(s).forEach(c=>{i.insertRule(c,i.cssRules.length)})).catch(s=>{console.error("Error loading remote stylesheet",s)})),console.error("Error inlining remote css file",a)}}),Promise.all(n).then(()=>(e.forEach(o=>{if("cssRules"in o)try{re(o.cssRules||[]).forEach(a=>{r.push(a)})}catch(a){console.error(`Error while reading CSS rules from ${o.href}`,a)}}),r))}function ea(e){return e.filter(t=>t.type===CSSRule.FONT_FACE_RULE).filter(t=>Qt(t.style.getPropertyValue("src")))}async function ta(e,t){if(e.ownerDocument==null)throw new Error("Provided element is not within a Document");let r=re(e.ownerDocument.styleSheets),n=await Jo(r,t);return ea(n)}function hn(e){return e.trim().replace(/["']/g,"")}function ra(e){let t=new Set;function r(n){(n.style.fontFamily||getComputedStyle(n).fontFamily).split(",").forEach(a=>{t.add(hn(a))}),Array.from(n.children).forEach(a=>{a instanceof HTMLElement&&r(a)})}return r(e),t}async function pn(e,t){let r=await ta(e,t),n=ra(e);return(await Promise.all(r.filter(a=>n.has(hn(a.style.fontFamily))).map(a=>{let i=a.parentStyleSheet?a.parentStyleSheet.href:null;return _t(a.cssText,i,t)}))).join(`
`)}async function gn(e,t){let r=t.fontEmbedCSS!=null?t.fontEmbedCSS:t.skipFonts?null:await pn(e,t);if(r){let n=document.createElement("style"),o=document.createTextNode(r);n.appendChild(o),e.firstChild?e.insertBefore(n,e.firstChild):e.appendChild(n)}}async function na(e,t={}){let{width:r,height:n}=jt(e,t),o=await je(e,t,!0);return await gn(o,t),await Zt(o,t),ln(o,t),await tn(o,r,n)}async function xn(e,t={}){let{width:r,height:n}=jt(e,t),o=await na(e,t),a=await Fe(o),i=document.createElement("canvas"),s=i.getContext("2d"),c=t.pixelRatio||Jr(),l=t.canvasWidth||r,u=t.canvasHeight||n;return i.width=l*c,i.height=u*c,t.skipAutoScale||en(i),i.style.width=`${l}`,i.style.height=`${u}`,t.backgroundColor&&(s.fillStyle=t.backgroundColor,s.fillRect(0,0,i.width,i.height)),s.drawImage(a,0,0,i.width,i.height),i}var Jt=640,er=227,wn=new Map;function oa(e){let t="";for(let n=0;n<e.length;n+=32768)t+=String.fromCharCode(...e.subarray(n,n+32768));return btoa(t)}async function We(e,t="font/woff2"){try{let r=await fetch(e,{mode:"cors"});if(!r.ok)return null;let n=await r.arrayBuffer();return`data:${t};base64,${oa(new Uint8Array(n))}`}catch{return null}}function aa(e="/assets/card-renderer"){let t=e.replace(/\/+$/,""),r=wn.get(t);if(r)return r;let n=(async()=>{let[o,a,i,s,c]=await Promise.all([We(`${t}/fonts/HapticPro-Regular.woff2`,"font/woff2"),We(`${t}/fonts/HapticPro-Extrabold.woff2`,"font/woff2"),We(`${t}/fonts/Jali_Greek_Variable_Italic.otf`,"font/otf"),We(`${t}/fonts/alteredicons.woff2`,"font/woff2"),We(`${t}/fonts/NotoSansSymbols-circled.woff2`,"font/woff2")]);if(!o&&!a&&!i&&!s&&!c)return ze(t);let l=[];return o&&l.push(`@font-face{font-family:'HapticPro';src:url('${o}') format('woff2');font-weight:400;font-style:normal;}`),a&&l.push(`@font-face{font-family:'HapticPro';src:url('${a}') format('woff2');font-weight:800;font-style:normal;}`),i&&l.push(`@font-face{font-family:'HapticPro';src:url('${i}') format('opentype');font-weight:400;font-style:italic;}`),s&&l.push(`@font-face{font-family:'alteredicons';src:url('${s}') format('woff2');font-weight:normal;font-style:normal;}`),c&&l.push(`@font-face{font-family:'NotoSansSymbols-circled';src:url('${c}') format('woff2');font-weight:normal;font-style:normal;}`),l.join(`
`)})();return wn.set(t,n),n}function tr(e){return new Promise((t,r)=>{let n=new Image;n.crossOrigin="anonymous",n.onload=()=>t(n),n.onerror=()=>r(new Error(`Failed to load image: ${e}`)),n.src=e})}async function sa(e,t,r){let n=t.illustrationSource;if(n){if(typeof n=="string")return{img:await tr(n),cleanup:()=>{}};let s=URL.createObjectURL(n);try{return{img:await tr(s),cleanup:()=>URL.revokeObjectURL(s)}}catch(c){throw URL.revokeObjectURL(s),c}}let o=oe(t.locale??e.forge?.lang),a=dt(ve(e,o)),i=[...lt(e,a,{cdnUrl:t.cdnUrl,communityCdnUrl:t.communityCdnUrl,locale:o}),`${r}/img/ALT_OFFICIAL_CARDBACK.png`];for(let s of i)try{return{img:await tr(s),cleanup:()=>{}}}catch{}throw new Error(`No illustration could be loaded for ${e.reference}`)}function ia(e,t,r=U,n=K){let o=document.createElement("canvas");o.width=r,o.height=n;let a=o.getContext("2d");if(!a)throw new Error("2D canvas context unavailable");let i=e.naturalWidth||e.width||r,s=e.naturalHeight||e.height||n,c=Math.max(r/i,n/s)*(t.zoom/100),l=i*c,u=s*c,f=t.x/100,d=t.y/100,w=(n-u)*d;if(a.fillStyle="#000000",a.fillRect(0,0,r,n),t.flipX){a.save(),a.translate(r,0),a.scale(-1,1);let C=(r-l)*(1-f);a.drawImage(e,C,w,l,u),a.restore()}else{let C=(r-l)*f;a.drawImage(e,C,w,l,u)}return o}function ca(e){let t=document.createElement("canvas");t.width=Jt,t.height=er;let r=t.getContext("2d");if(!r)throw new Error("2D canvas context unavailable");let n=e.width,o=Math.round(n*er/Jt),a=Math.round(e.height*.21);return r.drawImage(e,0,a,n,o,0,0,Jt,er),t}function Et(e,t,r){return new Promise((n,o)=>{e.toBlob(a=>{a?n(a):o(new Error(`Canvas export returned null for ${t}`))},t,r)})}function bn(){return new Promise(e=>{typeof requestAnimationFrame=="function"?requestAnimationFrame(()=>e()):setTimeout(e,0)})}async function Cn(e,t={}){let r=(t.assetsBaseUrl??"/assets/card-renderer").replace(/\/+$/,""),n=oe(t.locale??e.forge?.lang),o=wt(t.bgTransform??e.artConfig??e.forge?.bgTransform),a=ve(e,n),i=Oe[a].blackBleed,s=t.assetWebpQuality??.92,c=t.sdWebpQuality??.9,l=t.hdJpgQuality??.95;await Vr(r);let u=await aa(r),{img:f,cleanup:d}=await sa(e,t,r),w,C;try{w=ia(f,o,U,K),C=w.toDataURL("image/png")}finally{d()}let B=await Et(w,"image/webp",s),b;if((e.cardType?.reference??"").trim().toUpperCase()==="HERO"){let M=ca(w);b=await Et(M,"image/webp",s)}let A=document.createElement("div");A.style.cssText=`position:fixed;left:-99999px;top:0;width:${U}px;height:${K}px;overflow:hidden;pointer-events:none;z-index:-1;`;let S=document.createElement("style");S.textContent=be,A.appendChild(S);let v=Ce(e,{...t,locale:n,assetsBaseUrl:r,illustrationSource:C,bgTransform:{zoom:100,x:50,y:50,flipX:!1},qrNonce:t.qrNonce??!1});v.element.style.width=`${U}px`,v.element.style.height=`${K}px`,A.appendChild(v.element),document.body.appendChild(A);try{await v.ready,"fonts"in document&&document.fonts?.ready&&await document.fonts.ready,v.relayout(),await bn(),v.relayout(),await bn();let M=await xn(v.element,{width:U,height:K,pixelRatio:1,fontEmbedCSS:u,cacheBust:!1}),Z=await Et(M,"image/webp",c),se=document.createElement("canvas");se.width=U,se.height=K;let h=se.getContext("2d");if(!h)throw new Error("2D canvas context unavailable");h.fillStyle=i?"#000000":"#ffffff",h.fillRect(0,0,U,K),h.drawImage(M,0,0,U,K);let x=await Et(se,"image/jpeg",l);return{sdWebp:Z,hdJpg:x,assetWebp:B,...b?{heroWebp:b}:{}}}finally{v.cleanup(),A.remove()}}var la="https://cards.alteredcore.org",fa="/assets/card-renderer",ua=16,Rt=new Map,Tt=new Map,rr=new Map;function nr(){if(typeof window>"u")return{};let e=window.AC_CDN_CONFIG,t=window.ALTERED_RENDER_CONFIG;return{...e?.cdnUrl?{cdnUrl:e.cdnUrl}:{},...e?.communityCdnUrl?{communityCdnUrl:e.communityCdnUrl}:{},...e?.cardsApiUrl?{cardsApiUrl:e.cardsApiUrl}:{},...t}}function or(e,t){return(e&&e.trim()?e:t).replace(/\/+$/,"")}function yn(e){if(Array.isArray(e))return e;if(e&&typeof e=="object"){let t=e;if(Array.isArray(t.cards))return t.cards;if(Array.isArray(t.items))return t.items;if(Array.isArray(t["hydra:member"]))return t["hydra:member"];let r=Object.values(t).filter(n=>!!(n&&typeof n=="object"&&"reference"in n));if(r.length>0)return r}return[]}async function _n(e,t,r){let n=encodeURIComponent(t),o=[`${e}/api/cards/reference/${n}?locale=${r}`,`${e}/api/cards?reference=${n}&locale=${r}`];for(let a of o)try{let i=await fetch(a,{headers:{Accept:"application/json"}});if(!i.ok)continue;let s=await i.json();if(s&&typeof s=="object"&&"reference"in s)return s;let c=yn(s),l=c.find(u=>u.reference===t)??c[0];if(l)return l}catch{}return null}async function da(e,t,r){rr.delete(e);let n=Tt.get(e)??[];if(Tt.delete(e),n.length===0)return;let o=[...new Set(n.map(s=>s.ref))],a=new Map;try{let s=await fetch(`${t}/api/cards/batch?locale=${r}`,{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({references:o})});if(s.ok){let c=await s.json();for(let l of yn(c))l?.reference&&a.set(l.reference,l)}}catch{}let i=o.filter(s=>!a.has(s));i.length>0&&await Promise.all(i.map(async s=>{a.set(s,await _n(t,s,r))}));for(let s of n)s.resolve(a.get(s.ref)??null)}function En(e,t={}){let r=nr(),n=or(t.apiUrl??r.cardsApiUrl,la),o=oe(t.locale??r.locale),a=`${n}|${o}|${e}`,i=Rt.get(a);if(i)return i;let l=((t.fetchMode??r.fetchMode??"batch")==="single"?_n(n,e,o):new Promise((u,f)=>{let d=`${n}|${o}`,w=Tt.get(d)??[];w.push({ref:e,resolve:u,reject:f}),Tt.set(d,w),rr.has(d)||rr.set(d,setTimeout(()=>void da(d,n,o),ua))})).catch(u=>{throw Rt.delete(a),u});return Rt.set(a,l),l}function Es(){Rt.clear()}var ma=`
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
`,ar=class extends HTMLElement{static get observedAttributes(){return["ref","locale","collection","mode","api-url","cdn-url","community-cdn-url","assets-url","fetch-mode","eager"]}_card=null;_handle=null;_renderSeq=0;_shadow;constructor(){super(),this._shadow=this.attachShadow({mode:"open"})}get ref(){return this.getAttribute("ref")??""}set ref(t){this.setAttribute("ref",t)}get locale(){return oe(this.getAttribute("locale")??nr().locale)}set locale(t){this.setAttribute("locale",t)}get mode(){return(this.getAttribute("mode")??"").trim().toLowerCase()}set mode(t){this.setAttribute("mode",t)}get card(){return this._card}set card(t){this._card=t,this.isConnected&&this.render()}connectedCallback(){this.render()}disconnectedCallback(){this.disposeHandle()}attributeChangedCallback(){this.isConnected&&this.render()}disposeHandle(){this._handle&&(this._handle.cleanup(),this._handle=null)}ensureShadowStyles(t){if(bt(document,t),!this._shadow.querySelector("style[data-ac-wc]")){let r=document.createElement("style");r.setAttribute("data-ac-wc","true"),r.textContent=`${ze(t)}
${be}
${ma}`,this._shadow.appendChild(r)}}clearShadowContent(){for(let t of[...this._shadow.childNodes])t instanceof HTMLStyleElement&&t.hasAttribute("data-ac-wc")||this._shadow.removeChild(t)}markReady(t=""){if(this.dataset.ready="true",!this.querySelector("canvas[data-ac-ready]")){let r=document.createElement("canvas");r.width=744,r.height=1039,r.hidden=!0,r.setAttribute("aria-hidden","true"),r.dataset.acReady="true",this.appendChild(r)}this.dispatchEvent(new CustomEvent("card-rendered",{detail:{reference:this.ref,frameType:t},bubbles:!0}))}renderQrCodeOnly(t,r,n,o){let a=document.createElement("div");a.className="ac-wc-prebuilt";let i=document.createElement("img");i.className="ac-wc-prebuilt-img",i.alt=z(t.name,r)||t.reference,i.crossOrigin="anonymous",this.hasAttribute("eager")&&i.setAttribute("fetchpriority","high");let s=(t.hasCommunityImages?It(t.reference,{locale:r,cdnUrl:n,communityCdnUrl:o,hasCommunityImages:!0,imageVersion:t.imageVersion}):z(t.imagePath,r))||It(t.reference,{locale:r,cdnUrl:n,communityCdnUrl:o,hasCommunityImages:t.hasCommunityImages,imageVersion:t.imageVersion}),c=we(t),l=gt(t.reference,c,!1),{size:u,path:f}=pt(l),d=document.createElement("div");d.className="ac-card-qr",d.innerHTML=`<svg viewBox="0 0 ${u} ${u}" xmlns="http://www.w3.org/2000/svg"><path d="${f}" fill="#000000"/></svg>`;let w=()=>this.markReady("qrcode");i.addEventListener("load",w,{once:!0}),i.addEventListener("error",w,{once:!0}),i.src=s,a.appendChild(i),a.appendChild(d),this.clearShadowContent(),this._shadow.appendChild(a)}async render(){let t=++this._renderSeq,r=nr(),n=or(this.getAttribute("assets-url")??r.assetsBaseUrl,fa),o=or(this.getAttribute("cdn-url")??r.cdnUrl,$t),a=this.getAttribute("community-cdn-url")??r.communityCdnUrl,i=this.getAttribute("api-url")??r.cardsApiUrl,s=this.locale;this.ensureShadowStyles(n),delete this.dataset.ready,this.disposeHandle();let c=this._card,l=this.ref.trim();if(!c||l&&c.reference!==l){if(!l){this.clearShadowContent();return}this.clearShadowContent();let f=document.createElement("div");if(f.className="ac-wc-loading",this._shadow.appendChild(f),c=await En(l,{apiUrl:i,locale:s,fetchMode:this.getAttribute("fetch-mode")??void 0}),t!==this._renderSeq||!this.isConnected)return;c||(c={reference:l})}if(this.mode==="qrcode"){this.renderQrCodeOnly(c,s,o,a);return}let u=Ce(c,{locale:s,assetsBaseUrl:n,cdnUrl:o,communityCdnUrl:a,eager:this.hasAttribute("eager")});if(t!==this._renderSeq||!this.isConnected){u.cleanup();return}this._handle=u,this.clearShadowContent(),this._shadow.appendChild(u.element),await u.ready,!(t!==this._renderSeq||!this.isConnected)&&this.markReady(u.element.dataset.frameType??"")}};function Rn(e="altered-card"){typeof customElements<"u"&&!customElements.get(e)&&customElements.define(e,ar)}var ha={version:"1.0.0",init(e={}){typeof window<"u"&&(window.ALTERED_RENDER_CONFIG={...window.ALTERED_RENDER_CONFIG,...e}),Rn()},render(e,t={}){return Ce(e,t)},mount(e,t,r={}){let n=Ce(t,r);return e.replaceChildren(n.element),n},async mountFromApi(e,t,r={}){let n=await En(t,{apiUrl:r.apiUrl,locale:r.locale})??{reference:t},o=Ce(n,r);return e.replaceChildren(o.element),o},exportImages(e,t={}){return Cn(e,t)}};typeof window<"u"&&(window.AlteredRender=ha,Rn());})();
