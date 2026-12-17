"use strict";(()=>{var Ye="https://cdn.alteredcore.org",hr=["en","fr","es","de","it"],mr={en:"en_US",fr:"fr_FR",es:"es_ES",de:"de_DE",it:"it_IT"};function V(e){let t=(e??"en").trim().toLowerCase().slice(0,2);return hr.includes(t)?t:"en"}function O(e,t="en"){if(e==null)return"";if(typeof e=="string")return e;let n=V(t),r=mr[n];return e[n]||e[r]||e.en||e.en_US||Object.values(e).find(s=>typeof s=="string"&&s.length>0)||""}var lt=/^((?:ALT|FAN)_([A-Z0-9]+)_[A-Z]+_[A-Z]{2}_\d+)_U(?:_\d+)?$/i;function le(e){return e.trim().split("_")[1]??""}function ft(e){return e.trim().split("_")[3]??""}function pr(e){return e.trim().toUpperCase().startsWith("FAN_")}function gr(e){return lt.test(e.trim())}function wr(e){return lt.exec(e.trim())?.[1]??null}function yr(e){return e.trim().replace(/_U_\d+$/i,"_U")}function ut(e){switch(/_([CRUE])\d*(?:_\d+)?$/i.exec(e.trim())?.[1]?.toUpperCase()){case"R":return"RARE";case"U":return"UNIQUE";case"E":return"EXALTED";default:return"COMMON"}}function xe(e,t){return t&&t>0?`${e}?v=${t}`:e}function ie(e){return(e&&e.trim()?e:Ye).replace(/\/+$/,"")}function He(e,t={}){let n=V(t.locale),r=le(e);if(t.hasCommunityImages){let c=ie(t.communityCdnUrl??t.cdnUrl);return xe(`${c}/community/cards/${n}/${r}/${e}.webp`,t.imageVersion)}return`${ie(t.cdnUrl)}/cards/${n}/${r}/${e}.webp`}function Re(e,t="T1",n={}){let r=(e.reference??"").trim(),s=e.set?.reference||le(r),c=n.hasCommunityImages??e.hasCommunityImages??!1,a=n.imageVersion??e.imageVersion??0,o=ie(n.communityCdnUrl??n.cdnUrl),i=ie(n.cdnUrl),l=[];if(c&&r&&s){let h=yr(r);l.push(xe(`${o}/community/cards/assets/${s}/${h}.webp`,a),xe(`${o}/community/illustrations/${s}/${h}_FRAMELESS_${t}.webp`,a))}if(gr(r)){let h=wr(r);h&&s&&(l.push(`${i}/illustrations/${s}/${h}_U_FRAMELESS_${t}.webp`),s==="COREKS"&&l.push(`${i}/illustrations/CORE/${h.replace("_COREKS_","_CORE_")}_U_FRAMELESS_${t}.webp`),l.push(`${i}/cards/assets/${s}/${h}_U.webp`))}else if(r&&s){let h=r.split("_"),d=h.length>=6?`${h.slice(0,5).join("_")}_${h[5].charAt(0)}`:r;if(!pr(r)){if(l.push(`${i}/illustrations/${s}/${d}_FRAMELESS_${t}.webp`),s==="COREKS"){let b=d.replace("_COREKS_","_CORE_");l.push(`${i}/illustrations/CORE/${b}_FRAMELESS_${t}.webp`)}l.push(`${i}/cards/assets/${s}/${r}.webp`)}}if(Array.isArray(e.assets))for(let h of e.assets)typeof h=="string"&&h.length>0&&!l.includes(h)&&l.push(h);let w=O(e.imagePath,n.locale);return w&&!l.includes(w)&&l.push(w),[...new Set(l)]}function dt(e,t={}){let n=e?.reference,r=t.setHasLogo??e?.hasLogo??!1;if(!n||!r)return null;let s=(t.setLogoExtension??e?.logoExtension??"svg").replace(/^\./,"").toLowerCase(),c=t.setLogoVersion??e?.logoVersion??0,a=ie(t.communityCdnUrl??t.cdnUrl);return xe(`${a}/community/assets/logos/${n}.${s}`,c)}var _r={R:{glyph:"\uE024",scale:1,title:"Reserve"},J:{glyph:"\uE026",scale:.8,title:"Play"},H:{glyph:"\uE023",scale:1,title:"Hand"},T:{glyph:"\uE027",scale:1,title:"Exhaust"},D:{glyph:"\uE029",scale:1.2,title:"Discard from Reserve"},O:{glyph:"\uE02D",scale:1,title:"Ocean"},M:{glyph:"\uE025",scale:1,title:"Mountain"},V:{glyph:"\uE037",scale:1,title:"Forest"},I:{glyph:"\uE02F",scale:.8,title:"Initiative"}},mt="\uE02E",Cr=["\u24EA","\u2776","\u2777","\u2778","\u2779","\u277A","\u277B","\u277C","\u277D","\u277E"],br=/\[\[(.*?)\]\]|\[\]|\[(.*?)\]|#(.*?)#|\{([A-Za-z0-9])\}|[()]/g;function pt(e){return e.replace(/\{[A-Za-z0-9]\}/g,"X").replace(/\[\]/g,"").replace(/ {2,}/g," ").trim().length}function ht(e){return e?.trim()?e.replace(/—/g,"-").split(/  |\r?\n/).map(Er).filter(t=>t.some(n=>n.kind!=="text"||n.text.trim().length>0)):[]}function Er(e){let t=[],n=!1,r=(c,a={})=>{if(!c)return;let o={...a,...n?{italic:!0}:{}},i=t[t.length-1];i?.kind==="text"&&xr(i,o)?i.text+=c:t.push({kind:"text",text:c,...o})},s=0;for(let c of e.matchAll(br)){let a=c.index??0;r(e.slice(s,a)),s=a+c[0].length;let[o,i,l,w,h]=c;if(i!==void 0)r(i,{bold:!0,underline:!0});else if(o==="[]")r(" ");else if(l!==void 0)r(l,{bold:!0});else if(w!==void 0)r(w,{gold:!0});else if(h!==void 0){let d=_r[h.toUpperCase()];d?t.push({kind:"icon",...d}):/\d/.test(h)?t.push({kind:"number",glyph:Cr[Number(h)],text:h}):r(h,{bold:!0})}else o==="("?(r("("),n=!0):(n=!1,r(")"))}return r(e.slice(s)),t}function xr(e,t){return!!e.bold==!!t.bold&&!!e.italic==!!t.italic&&!!e.underline==!!t.underline&&!!e.gold==!!t.gold}var Rr={"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"};function fe(e){return e.replace(/[&<>"']/g,t=>Rr[t])}function qe(e){return e.map(t=>`<p>${t.map(Ar).join("")}</p>`).join("")}function Ar(e){if(e.kind==="icon"){let n=fe(e.title);return`<span class="glyph" role="img" style="font-size:${e.scale}em" aria-label="${n}" title="${n}">${fe(e.glyph)}</span>`}if(e.kind==="number")return`<span class="num" role="img" aria-label="${fe(e.text)}">${fe(e.glyph)}</span>`;let t=[e.bold&&"b",e.italic&&"i",e.underline&&"u",e.gold&&"gold"].filter(Boolean).join(" ");return`<span${t?` class="${t}"`:""}>${fe(e.text)}</span>`}function Xe(e){return e.reduce((n,r)=>n+r.reduce((s,c)=>s+(c.kind==="text"?c.text.length:1),0),0)+Math.max(0,e.length-1)}function je(e,t="en"){return e?(Array.isArray(e)?e:[e]).map(r=>O(r,t)).filter(Boolean).join("  "):""}function gt(e,t="en"){return{main:ht(O(e.mainEffect,t)),echo:ht(je(e.echoEffect,t))}}function wt(e,t,n){return n.reduce((r,[s,c])=>e>=s?c:r,t)}function yt(e){return wt(e,31,[[180,28],[250,25],[330,22],[420,19]])}function _t(e){return wt(e,25,[[120,22],[180,19],[250,16]])}var U=744,j=1039,Ct=["AX","BR","LY","MU","OR","YZ","NE"],bt={axiom:"AX",ax:"AX",bravos:"BR",br:"BR",lyra:"LY",ly:"LY",muna:"MU",mu:"MU",ordis:"OR",or:"OR",yzmir:"YZ",yz:"YZ","no faction":"NE",neutral:"NE",neutre:"NE",ne:"NE"},xt=new Set(["ALIZE","BISE","CORE","COREKS","CYCLONE","DUSTER","EOLE","FUGUE"]);function Ve(e){let t=e.faction?.code?.trim().toUpperCase();if(t&&Ct.includes(t))return t;let n=e.faction?.name?.trim().toLowerCase();if(n&&bt[n])return bt[n];let r=ft(e.reference??"").toUpperCase();return Ct.includes(r)?r:"AX"}function ue(e){let t=(e.cardRarity?.reference??e.rarity?.reference??ut(e.reference??"")).trim().toUpperCase();return t==="RARE"||t==="R"||t==="R1"||t==="R2"?"RARE":t==="EXALTED"||t==="E"?"EXALTED":t==="UNIQUE"||t==="U"?"UNIQUE":"COMMON"}function We(e){return(e.cardType?.reference??"").trim().toUpperCase()}function Tr(e,t){let n=t.toUpperCase();return(e.cardSubTypes??[]).some(r=>(r.reference??"").trim().toUpperCase()===n)}function ze(e){let t=We(e);return t==="EXPEDITION_PERMANENT"||(t==="PERMANENT"||t==="LANDMARK_PERMANENT")&&Tr(e,"EXPEDITION")}function Et(e){let t=We(e);return!ze(e)&&(t==="PERMANENT"||t==="LANDMARK_PERMANENT")}function de(e,t="en"){let n=e.forge?.frameType;if(n&&n in he)return n;let r=We(e),s=Ve(e),c=ue(e),a=pt(O(e.mainEffect,t)),i=je(e.echoEffect,t).trim().length>0?a>=200?2:1:a>=200?4:3;if(r==="HERO")return"hero_c_1";if(r==="TOKEN_LANDMARK_PERMANENT")return s==="NE"?"tok_ne_perm":"tok_perm";if(r==="TOKEN"||r==="TOKEN_MANA"){let w=a>=100||r==="TOKEN_MANA";return s==="NE"?w?"tok_ne_2":"tok_ne_1":w?"tok_c_2":"tok_c_1"}if(c==="UNIQUE")return`char_u_${i}`;if(c==="EXALTED")return Et(e)?s==="AX"||s==="OR"?`perm_e_${i}`:`perm_r_${i}`:ze(e)?`expperm_r_${i}`:r==="SPELL"?`spell_r_${i}`:`char_e_${i}`;let l=c==="RARE"?"r":"c";return ze(e)?`expperm_${l}_${i}`:Et(e)?`perm_${l}_${i}`:r==="SPELL"?`spell_${l}_${i}`:`char_${l}_${i}`}function Ae(e){return e.endsWith("_2")?"T2":e.endsWith("_3")?"T3":e.endsWith("_4")?"T4":"T1"}var he={char_c_1:{category:"character",blackBleed:!0,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,effectsY:65,effectsColor:"#000000",hasEchoBox:!0},char_c_2:{category:"character",blackBleed:!0,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,effectsY:57,effectsColor:"#000000",hasEchoBox:!0},char_c_3:{category:"character",blackBleed:!0,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,effectsY:72.5,effectsColor:"#000000",hasEchoBox:!1},char_c_4:{category:"character",blackBleed:!0,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,effectsY:64.5,effectsColor:"#000000",hasEchoBox:!1},char_r_1:{category:"character",blackBleed:!1,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,effectsY:65,effectsColor:"#000000",hasEchoBox:!0},char_r_2:{category:"character",blackBleed:!1,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,effectsY:57,effectsColor:"#000000",hasEchoBox:!0},char_r_3:{category:"character",blackBleed:!1,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,effectsY:72.5,effectsColor:"#000000",hasEchoBox:!1},char_r_4:{category:"character",blackBleed:!1,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,effectsY:64.5,effectsColor:"#000000",hasEchoBox:!1},char_u_1:{category:"character",blackBleed:!1,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,effectsY:65.5,effectsColor:"#FFFFFF",hasEchoBox:!0},char_u_2:{category:"character",blackBleed:!1,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,effectsY:58,effectsColor:"#FFFFFF",hasEchoBox:!0},char_u_3:{category:"character",blackBleed:!1,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,effectsY:73,effectsColor:"#FFFFFF",hasEchoBox:!1},char_u_4:{category:"character",blackBleed:!1,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!0,showHeroStats:!1,effectsX:8,effectsY:65,effectsColor:"#FFFFFF",hasEchoBox:!1},char_e_1:{category:"character",blackBleed:!1,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!0,showHeroStats:!1,effectsX:7,effectsY:64.5,effectsColor:"#FFFFFF",hasEchoBox:!0},char_e_2:{category:"character",blackBleed:!1,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!0,showHeroStats:!1,effectsX:7,effectsY:57,effectsColor:"#FFFFFF",hasEchoBox:!0},char_e_3:{category:"character",blackBleed:!1,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!0,showHeroStats:!1,effectsX:7,effectsY:72.5,effectsColor:"#FFFFFF",hasEchoBox:!1},char_e_4:{category:"character",blackBleed:!1,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!0,showHeroStats:!1,effectsX:7,effectsY:64.5,effectsColor:"#FFFFFF",hasEchoBox:!1},perm_c_1:{category:"landpermanent",blackBleed:!0,cardNameY:51.75,cardTypeY:55.5,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:71.75,effectsColor:"#000000",hasEchoBox:!0},perm_c_2:{category:"landpermanent",blackBleed:!0,cardNameY:44.5,cardTypeY:48.25,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:65,effectsColor:"#000000",hasEchoBox:!0},perm_c_3:{category:"landpermanent",blackBleed:!0,cardNameY:58.75,cardTypeY:62.75,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:80.25,effectsColor:"#000000",hasEchoBox:!1},perm_c_4:{category:"landpermanent",blackBleed:!0,cardNameY:52,cardTypeY:56,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:71.75,effectsColor:"#000000",hasEchoBox:!1},perm_r_1:{category:"landpermanent",blackBleed:!1,cardNameY:51.75,cardTypeY:56,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:71.75,effectsColor:"#000000",hasEchoBox:!0},perm_r_2:{category:"landpermanent",blackBleed:!1,cardNameY:44.5,cardTypeY:48.5,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:65,effectsColor:"#000000",hasEchoBox:!0},perm_r_3:{category:"landpermanent",blackBleed:!1,cardNameY:58.75,cardTypeY:62.75,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:80.25,effectsColor:"#000000",hasEchoBox:!1},perm_r_4:{category:"landpermanent",blackBleed:!1,cardNameY:52,cardTypeY:56,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:71.75,effectsColor:"#000000",hasEchoBox:!1},perm_e_1:{category:"landpermanent",blackBleed:!1,cardNameY:51.75,cardTypeY:56,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:71.75,effectsColor:"#FFFFFF",hasEchoBox:!1},perm_e_2:{category:"landpermanent",blackBleed:!1,cardNameY:51.75,cardTypeY:56,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:71.75,effectsColor:"#FFFFFF",hasEchoBox:!1},perm_e_3:{category:"landpermanent",blackBleed:!1,cardNameY:51.75,cardTypeY:56,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:71.75,effectsColor:"#FFFFFF",hasEchoBox:!1},perm_e_4:{category:"landpermanent",blackBleed:!1,cardNameY:51.75,cardTypeY:56,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:71.75,effectsColor:"#FFFFFF",hasEchoBox:!1},expperm_c_1:{category:"exppermanent",blackBleed:!0,cardNameY:52,cardTypeY:56,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:71.75,effectsColor:"#000000",hasEchoBox:!0},expperm_c_2:{category:"exppermanent",blackBleed:!0,cardNameY:45,cardTypeY:48.5,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:65,effectsColor:"#000000",hasEchoBox:!0},expperm_c_3:{category:"exppermanent",blackBleed:!0,cardNameY:59,cardTypeY:63,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:80.5,effectsColor:"#000000",hasEchoBox:!1},expperm_c_4:{category:"exppermanent",blackBleed:!0,cardNameY:52.5,cardTypeY:56.25,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:72,effectsColor:"#000000",hasEchoBox:!1},expperm_r_1:{category:"exppermanent",blackBleed:!1,cardNameY:52,cardTypeY:56,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:71.75,effectsColor:"#000000",hasEchoBox:!0},expperm_r_2:{category:"exppermanent",blackBleed:!1,cardNameY:44.75,cardTypeY:48.75,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:65,effectsColor:"#000000",hasEchoBox:!0},expperm_r_3:{category:"exppermanent",blackBleed:!1,cardNameY:59,cardTypeY:63,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:80.5,effectsColor:"#000000",hasEchoBox:!1},expperm_r_4:{category:"exppermanent",blackBleed:!1,cardNameY:52.25,cardTypeY:56.25,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:72,effectsColor:"#000000",hasEchoBox:!1},spell_c_1:{category:"spell",blackBleed:!0,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:65,effectsColor:"#000000",hasEchoBox:!0},spell_c_2:{category:"spell",blackBleed:!0,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:56.5,effectsColor:"#000000",hasEchoBox:!0},spell_c_3:{category:"spell",blackBleed:!0,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:72.25,effectsColor:"#000000",hasEchoBox:!1},spell_c_4:{category:"spell",blackBleed:!0,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:64,effectsColor:"#000000",hasEchoBox:!1},spell_r_1:{category:"spell",blackBleed:!1,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:65,effectsColor:"#000000",hasEchoBox:!0},spell_r_2:{category:"spell",blackBleed:!1,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:56.5,effectsColor:"#000000",hasEchoBox:!0},spell_r_3:{category:"spell",blackBleed:!1,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:72.25,effectsColor:"#000000",hasEchoBox:!1},spell_r_4:{category:"spell",blackBleed:!1,cardNameY:8.25,cardTypeY:12.25,showCosts:!0,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:64,effectsColor:"#000000",hasEchoBox:!1},hero_c_1:{category:"hero",blackBleed:!1,cardNameY:9,cardTypeY:13.75,showCosts:!1,showBiomes:!1,showHeroStats:!0,effectsX:8,effectsY:71.5,effectsColor:"#000000",hasEchoBox:!1},tok_c_1:{category:"token",blackBleed:!0,cardNameY:8.25,cardTypeY:12.25,showCosts:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,effectsY:83,effectsColor:"#000000",hasEchoBox:!1},tok_c_2:{category:"token",blackBleed:!0,cardNameY:8.25,cardTypeY:12.25,showCosts:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,effectsY:73,effectsColor:"#000000",hasEchoBox:!1},tok_recall_1:{category:"token",blackBleed:!0,cardNameY:8.25,cardTypeY:12.25,showCosts:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,effectsY:83,effectsColor:"#000000",hasEchoBox:!1},tok_recall_2:{category:"token",blackBleed:!0,cardNameY:8.25,cardTypeY:12.25,showCosts:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,effectsY:73,effectsColor:"#000000",hasEchoBox:!1},tok_perm:{category:"token",blackBleed:!0,cardNameY:51.75,cardTypeY:55.5,showCosts:!1,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:83,effectsColor:"#000000",hasEchoBox:!1},tok_ne_1:{category:"token",blackBleed:!0,cardNameY:8.25,cardTypeY:12.25,showCosts:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,effectsY:83,effectsColor:"#000000",hasEchoBox:!1},tok_ne_2:{category:"token",blackBleed:!0,cardNameY:8.25,cardTypeY:12.25,showCosts:!1,showBiomes:!0,showHeroStats:!1,effectsX:8,effectsY:73,effectsColor:"#000000",hasEchoBox:!1},tok_ne_perm:{category:"token",blackBleed:!0,cardNameY:51.75,cardTypeY:55.5,showCosts:!1,showBiomes:!1,showHeroStats:!1,effectsX:8,effectsY:83,effectsColor:"#000000",hasEchoBox:!1}};function Rt(e,t){if(e==="NE"){if(t==="tok_ne_perm"||t==="tok_perm")return"frames/OFFICIAL/NE/ALT_NE_FRAME_TOKEN-PERMANENT.png";if(t==="tok_ne_2"||t==="tok_c_2")return"frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_T3.png";if(t.startsWith("tok_"))return"frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_T0.png";e="AX"}let n=e,r=t.slice(-1);return t.startsWith("char_c_")?`frames/OFFICIAL/${n}/ALT_${n}_C_FRAME_CHARACTER_T${r}.png`:t.startsWith("char_r_")?`frames/OFFICIAL/${n}/ALT_${n}_R_FRAME_CHARACTER_T${r}.png`:t.startsWith("char_u_")?`frames/OFFICIAL/${n}/ALT_${n}_U_FRAME_CHARACTER_T${r}.png`:t.startsWith("char_e_")?`frames/OFFICIAL/${n}/ALT_${n}_E_FRAME_EXALTED_CHARACTER_T${r}.png`:t.startsWith("perm_c_")?`frames/OFFICIAL/${n}/ALT_${n}_C_FRAME_PERMANENT_T${r}.png`:t.startsWith("perm_r_")?`frames/OFFICIAL/${n}/ALT_${n}_R_FRAME_PERMANENT_T${r}.png`:t.startsWith("perm_e_")?n==="AX"||n==="OR"?`frames/OFFICIAL/${n}/ALT_${n}_E_FRAME_EXALTED_PERMANENT_T${r}.png`:`frames/OFFICIAL/${n}/ALT_${n}_R_FRAME_PERMANENT_T${r}.png`:t==="expperm_c_1"?`frames/OFFICIAL/${n}/ALT_${n}_FRAME_PROWESS_C_T1.png`:t==="expperm_c_2"?`frames/OFFICIAL/${n}/ALT_${n}_FRAME_PROWESS_C_T2.png`:t==="expperm_c_3"?`frames/OFFICIAL/${n}/ALT_${n}_FRAME_PROWESS_R_T1.png`:t==="expperm_c_4"?`frames/OFFICIAL/${n}/ALT_${n}_FRAME_PROWESS_R_T2.png`:t==="expperm_r_1"?`frames/OFFICIAL/${n}/ALT_${n}_FRAME_PROWESS_R_F${n}_T1.png`:t==="expperm_r_2"?`frames/OFFICIAL/${n}/ALT_${n}_FRAME_PROWESS_R_F${n}_T2.png`:t==="expperm_r_3"?`frames/OFFICIAL/${n}/ALT_${n}_FRAME_PROWESS_E_T1.png`:t==="expperm_r_4"?`frames/OFFICIAL/${n}/ALT_${n}_FRAME_PROWESS_E_T2.png`:t.startsWith("spell_c_")?`frames/OFFICIAL/${n}/ALT_${n}_C_FRAME_SPELL_T${r}.png`:t.startsWith("spell_r_")?`frames/OFFICIAL/${n}/ALT_${n}_R_FRAME_SPELL_T${r}.png`:t==="hero_c_1"?`frames/OFFICIAL/${n}/ALT_${n}_FRAME_HERO.png`:t==="tok_c_1"||t==="tok_ne_1"?`frames/OFFICIAL/${n}/ALT_${n}_FRAME_TOKEN_T0.png`:t==="tok_c_2"||t==="tok_ne_2"?`frames/OFFICIAL/${n}/ALT_${n}_FRAME_TOKEN_T3.png`:t==="tok_recall_1"?`frames/OFFICIAL/${n}/ALT_${n}_C_FRAME_TOKEN_RECALL_T0.png`:t==="tok_recall_2"?`frames/OFFICIAL/${n}/ALT_${n}_C_FRAME_TOKEN_RECALL_T3.png`:t==="tok_perm"||t==="tok_ne_perm"?`frames/OFFICIAL/${n}/ALT_${n}_FRAME_TOKEN-PERMANENT.png`:`frames/OFFICIAL/${n}/ALT_${n}_C_FRAME_CHARACTER_T1.png`}function At(e){let t=e.filter(c=>c>0),n=Math.max(...e),r=t.length?Math.min(...t):null,s=e.every(c=>c>0);return e.map(c=>c===0?"zero":c===n&&e.filter(a=>a===n).length===1&&t.length>=2?"best":c===r&&t.filter(a=>a===r).length===1&&s?"small":"normal")}var Tt={zero:"ZERO",small:"SMALL",normal:"MID",best:"BIG"},Qe=[{key:"forest",file:"FOREST",row:"f",label:"Forest"},{key:"mountain",file:"MOUNTAIN",row:"m",label:"Mountain"},{key:"ocean",file:"OCEAN",row:"o",label:"Ocean"}];function Lt(e){let t=e.collectorNumberFormatedId??e.collectorNumberFormatted;if(t)return t;let n=e.reference??"",r=n.split("_"),s=r.length>=6?r.slice(3).join("-"):n,c=e.set?.code??"";return c?`${c}-${s}`:s}function Bt(e,t="en"){let n=O(e.cardType?.name,t),r=(e.cardSubTypes??[]).map(s=>O(s.name,t)).filter(Boolean).join(", ");return r?`${n} - ${r}`:n}function St(e){return e.artists?.[0]?.name?e.artists[0].name:e.artists?.[0]?.nickName?e.artists[0].nickName:typeof e.artist=="string"?e.artist:e.artist&&typeof e.artist=="object"?e.artist.name??e.artist.nickName??"":""}var ee=function(e,t){let s=e,c=me[t],a=null,o=0,i=null,l=[],w={},h=function(u,g){o=s*4+17,a=(function(f){let p=new Array(f);for(let m=0;m<f;m+=1){p[m]=new Array(f);for(let y=0;y<f;y+=1)p[m][y]=null}return p})(o),d(0,0),d(o-7,0),d(0,o-7),T(),k(),$(u,g),s>=7&&F(u),i==null&&(i=X(s,c,l)),S(i,g)},d=function(u,g){for(let f=-1;f<=7;f+=1)if(!(u+f<=-1||o<=u+f))for(let p=-1;p<=7;p+=1)g+p<=-1||o<=g+p||(0<=f&&f<=6&&(p==0||p==6)||0<=p&&p<=6&&(f==0||f==6)||2<=f&&f<=4&&2<=p&&p<=4?a[u+f][g+p]=!0:a[u+f][g+p]=!1)},b=function(){let u=0,g=0;for(let f=0;f<8;f+=1){h(!0,f);let p=Q.getLostPoint(w);(f==0||u>p)&&(u=p,g=f)}return g},k=function(){for(let u=8;u<o-8;u+=1)a[u][6]==null&&(a[u][6]=u%2==0);for(let u=8;u<o-8;u+=1)a[6][u]==null&&(a[6][u]=u%2==0)},T=function(){let u=Q.getPatternPosition(s);for(let g=0;g<u.length;g+=1)for(let f=0;f<u.length;f+=1){let p=u[g],m=u[f];if(a[p][m]==null)for(let y=-2;y<=2;y+=1)for(let _=-2;_<=2;_+=1)y==-2||y==2||_==-2||_==2||y==0&&_==0?a[p+y][m+_]=!0:a[p+y][m+_]=!1}},F=function(u){let g=Q.getBCHTypeNumber(s);for(let f=0;f<18;f+=1){let p=!u&&(g>>f&1)==1;a[Math.floor(f/3)][f%3+o-8-3]=p}for(let f=0;f<18;f+=1){let p=!u&&(g>>f&1)==1;a[f%3+o-8-3][Math.floor(f/3)]=p}},$=function(u,g){let f=c<<3|g,p=Q.getBCHTypeInfo(f);for(let m=0;m<15;m+=1){let y=!u&&(p>>m&1)==1;m<6?a[m][8]=y:m<8?a[m+1][8]=y:a[o-15+m][8]=y}for(let m=0;m<15;m+=1){let y=!u&&(p>>m&1)==1;m<8?a[8][o-m-1]=y:m<9?a[8][15-m-1+1]=y:a[8][15-m-1]=y}a[o-8][8]=!u},S=function(u,g){let f=-1,p=o-1,m=7,y=0,_=Q.getMaskFunction(g);for(let x=o-1;x>0;x-=2)for(x==6&&(x-=1);;){for(let R=0;R<2;R+=1)if(a[p][x-R]==null){let L=!1;y<u.length&&(L=(u[y]>>>m&1)==1),_(p,x-R)&&(L=!L),a[p][x-R]=L,m-=1,m==-1&&(y+=1,m=7)}if(p+=f,p<0||o<=p){p-=f,f=-f;break}}},q=function(u,g){let f=0,p=0,m=0,y=new Array(g.length),_=new Array(g.length);for(let C=0;C<g.length;C+=1){let A=g[C].dataCount,N=g[C].totalCount-A;p=Math.max(p,A),m=Math.max(m,N),y[C]=new Array(A);for(let E=0;E<y[C].length;E+=1)y[C][E]=255&u.getBuffer()[E+f];f+=A;let J=Q.getErrorCorrectPolynomial(N),Ee=pe(y[C],J.getLength()-1).mod(J);_[C]=new Array(J.getLength()-1);for(let E=0;E<_[C].length;E+=1){let B=E+Ee.getLength()-_[C].length;_[C][E]=B>=0?Ee.getAt(B):0}}let x=0;for(let C=0;C<g.length;C+=1)x+=g[C].totalCount;let R=new Array(x),L=0;for(let C=0;C<p;C+=1)for(let A=0;A<g.length;A+=1)C<y[A].length&&(R[L]=y[A][C],L+=1);for(let C=0;C<m;C+=1)for(let A=0;A<g.length;A+=1)C<_[A].length&&(R[L]=_[A][C],L+=1);return R},X=function(u,g,f){let p=Ft.getRSBlocks(u,g),m=kt();for(let _=0;_<f.length;_+=1){let x=f[_];m.put(x.getMode(),4),m.put(x.getLength(),Q.getLengthInBits(x.getMode(),u)),x.write(m)}let y=0;for(let _=0;_<p.length;_+=1)y+=p[_].dataCount;if(m.getLengthInBits()>y*8)throw"code length overflow. ("+m.getLengthInBits()+">"+y*8+")";for(m.getLengthInBits()+4<=y*8&&m.put(0,4);m.getLengthInBits()%8!=0;)m.putBit(!1);for(;!(m.getLengthInBits()>=y*8||(m.put(236,8),m.getLengthInBits()>=y*8));)m.put(17,8);return q(m,p)};w.addData=function(u,g){g=g||"Byte";let f=null;switch(g){case"Numeric":f=Lr(u);break;case"Alphanumeric":f=Br(u);break;case"Byte":f=Sr(u);break;case"Kanji":f=Fr(u);break;default:throw"mode:"+g}l.push(f),i=null},w.isDark=function(u,g){if(u<0||o<=u||g<0||o<=g)throw u+","+g;return a[u][g]},w.getModuleCount=function(){return o},w.make=function(){if(s<1){let u=1;for(;u<40;u++){let g=Ft.getRSBlocks(u,c),f=kt();for(let m=0;m<l.length;m++){let y=l[m];f.put(y.getMode(),4),f.put(y.getLength(),Q.getLengthInBits(y.getMode(),u)),y.write(f)}let p=0;for(let m=0;m<g.length;m++)p+=g[m].dataCount;if(f.getLengthInBits()<=p*8)break}s=u}h(!1,b())},w.createTableTag=function(u,g){u=u||2,g=typeof g>"u"?u*4:g;let f="";f+='<table style="',f+=" border-width: 0px; border-style: none;",f+=" border-collapse: collapse;",f+=" padding: 0px; margin: "+g+"px;",f+='">',f+="<tbody>";for(let p=0;p<w.getModuleCount();p+=1){f+="<tr>";for(let m=0;m<w.getModuleCount();m+=1)f+='<td style="',f+=" border-width: 0px; border-style: none;",f+=" border-collapse: collapse;",f+=" padding: 0px; margin: 0px;",f+=" width: "+u+"px;",f+=" height: "+u+"px;",f+=" background-color: ",f+=w.isDark(p,m)?"#000000":"#ffffff",f+=";",f+='"/>';f+="</tr>"}return f+="</tbody>",f+="</table>",f},w.createSvgTag=function(u,g,f,p){let m={};typeof arguments[0]=="object"&&(m=arguments[0],u=m.cellSize,g=m.margin,f=m.alt,p=m.title),u=u||2,g=typeof g>"u"?u*4:g,f=typeof f=="string"?{text:f}:f||{},f.text=f.text||null,f.id=f.text?f.id||"qrcode-description":null,p=typeof p=="string"?{text:p}:p||{},p.text=p.text||null,p.id=p.text?p.id||"qrcode-title":null;let y=w.getModuleCount()*u+g*2,_,x,R,L,C="",A;for(A="l"+u+",0 0,"+u+" -"+u+",0 0,-"+u+"z ",C+='<svg version="1.1" xmlns="http://www.w3.org/2000/svg"',C+=m.scalable?"":' width="'+y+'px" height="'+y+'px"',C+=' viewBox="0 0 '+y+" "+y+'" ',C+=' preserveAspectRatio="xMinYMin meet"',C+=p.text||f.text?' role="img" aria-labelledby="'+v([p.id,f.id].join(" ").trim())+'"':"",C+=">",C+=p.text?'<title id="'+v(p.id)+'">'+v(p.text)+"</title>":"",C+=f.text?'<description id="'+v(f.id)+'">'+v(f.text)+"</description>":"",C+='<rect width="100%" height="100%" fill="white" cx="0" cy="0"/>',C+='<path d="',R=0;R<w.getModuleCount();R+=1)for(L=R*u+g,_=0;_<w.getModuleCount();_+=1)w.isDark(R,_)&&(x=_*u+g,C+="M"+x+","+L+A);return C+='" stroke="transparent" fill="black"/>',C+="</svg>",C},w.createDataURL=function(u,g){u=u||2,g=typeof g>"u"?u*4:g;let f=w.getModuleCount()*u+g*2,p=g,m=f-g;return Mr(f,f,function(y,_){if(p<=y&&y<m&&p<=_&&_<m){let x=Math.floor((y-p)/u),R=Math.floor((_-p)/u);return w.isDark(R,x)?0:1}else return 1})},w.createImgTag=function(u,g,f){u=u||2,g=typeof g>"u"?u*4:g;let p=w.getModuleCount()*u+g*2,m="";return m+="<img",m+=' src="',m+=w.createDataURL(u,g),m+='"',m+=' width="',m+=p,m+='"',m+=' height="',m+=p,m+='"',f&&(m+=' alt="',m+=v(f),m+='"'),m+="/>",m};let v=function(u){let g="";for(let f=0;f<u.length;f+=1){let p=u.charAt(f);switch(p){case"<":g+="&lt;";break;case">":g+="&gt;";break;case"&":g+="&amp;";break;case'"':g+="&quot;";break;default:g+=p;break}}return g},D=function(u){u=typeof u>"u"?2:u;let f=w.getModuleCount()*1+u*2,p=u,m=f-u,y,_,x,R,L,C={"\u2588\u2588":"\u2588","\u2588 ":"\u2580"," \u2588":"\u2584","  ":" "},A={"\u2588\u2588":"\u2580","\u2588 ":"\u2580"," \u2588":" ","  ":" "},N="";for(y=0;y<f;y+=2){for(x=Math.floor((y-p)/1),R=Math.floor((y+1-p)/1),_=0;_<f;_+=1)L="\u2588",p<=_&&_<m&&p<=y&&y<m&&w.isDark(x,Math.floor((_-p)/1))&&(L=" "),p<=_&&_<m&&p<=y+1&&y+1<m&&w.isDark(R,Math.floor((_-p)/1))?L+=" ":L+="\u2588",N+=u<1&&y+1>=m?A[L]:C[L];N+=`
`}return f%2&&u>0?N.substring(0,N.length-f-1)+Array(f+1).join("\u2580"):N.substring(0,N.length-1)};return w.createASCII=function(u,g){if(u=u||1,u<2)return D(g);u-=1,g=typeof g>"u"?u*2:g;let f=w.getModuleCount()*u+g*2,p=g,m=f-g,y,_,x,R,L=Array(u+1).join("\u2588\u2588"),C=Array(u+1).join("  "),A="",N="";for(y=0;y<f;y+=1){for(x=Math.floor((y-p)/u),N="",_=0;_<f;_+=1)R=1,p<=_&&_<m&&p<=y&&y<m&&w.isDark(x,Math.floor((_-p)/u))&&(R=0),N+=R?L:C;for(x=0;x<u;x+=1)A+=N+`
`}return A.substring(0,A.length-1)},w.renderTo2dContext=function(u,g){g=g||2;let f=w.getModuleCount();for(let p=0;p<f;p++)for(let m=0;m<f;m++)u.fillStyle=w.isDark(p,m)?"black":"white",u.fillRect(m*g,p*g,g,g)},w};ee.stringToBytes=function(e){let t=[];for(let n=0;n<e.length;n+=1){let r=e.charCodeAt(n);t.push(r&255)}return t};ee.createStringToBytes=function(e,t){let n=(function(){let s=$r(e),c=function(){let i=s.read();if(i==-1)throw"eof";return i},a=0,o={};for(;;){let i=s.read();if(i==-1)break;let l=c(),w=c(),h=c(),d=String.fromCharCode(i<<8|l),b=w<<8|h;o[d]=b,a+=1}if(a!=t)throw a+" != "+t;return o})(),r=63;return function(s){let c=[];for(let a=0;a<s.length;a+=1){let o=s.charCodeAt(a);if(o<128)c.push(o);else{let i=n[s.charAt(a)];typeof i=="number"?(i&255)==i?c.push(i):(c.push(i>>>8),c.push(i&255)):c.push(r)}}return c}};var I={MODE_NUMBER:1,MODE_ALPHA_NUM:2,MODE_8BIT_BYTE:4,MODE_KANJI:8},me={L:1,M:0,Q:3,H:2},W={PATTERN000:0,PATTERN001:1,PATTERN010:2,PATTERN011:3,PATTERN100:4,PATTERN101:5,PATTERN110:6,PATTERN111:7},Q=(function(){let e=[[],[6,18],[6,22],[6,26],[6,30],[6,34],[6,22,38],[6,24,42],[6,26,46],[6,28,50],[6,30,54],[6,32,58],[6,34,62],[6,26,46,66],[6,26,48,70],[6,26,50,74],[6,30,54,78],[6,30,56,82],[6,30,58,86],[6,34,62,90],[6,28,50,72,94],[6,26,50,74,98],[6,30,54,78,102],[6,28,54,80,106],[6,32,58,84,110],[6,30,58,86,114],[6,34,62,90,118],[6,26,50,74,98,122],[6,30,54,78,102,126],[6,26,52,78,104,130],[6,30,56,82,108,134],[6,34,60,86,112,138],[6,30,58,86,114,142],[6,34,62,90,118,146],[6,30,54,78,102,126,150],[6,24,50,76,102,128,154],[6,28,54,80,106,132,158],[6,32,58,84,110,136,162],[6,26,54,82,110,138,166],[6,30,58,86,114,142,170]],t=1335,n=7973,r=21522,s={},c=function(a){let o=0;for(;a!=0;)o+=1,a>>>=1;return o};return s.getBCHTypeInfo=function(a){let o=a<<10;for(;c(o)-c(t)>=0;)o^=t<<c(o)-c(t);return(a<<10|o)^r},s.getBCHTypeNumber=function(a){let o=a<<12;for(;c(o)-c(n)>=0;)o^=n<<c(o)-c(n);return a<<12|o},s.getPatternPosition=function(a){return e[a-1]},s.getMaskFunction=function(a){switch(a){case W.PATTERN000:return function(o,i){return(o+i)%2==0};case W.PATTERN001:return function(o,i){return o%2==0};case W.PATTERN010:return function(o,i){return i%3==0};case W.PATTERN011:return function(o,i){return(o+i)%3==0};case W.PATTERN100:return function(o,i){return(Math.floor(o/2)+Math.floor(i/3))%2==0};case W.PATTERN101:return function(o,i){return o*i%2+o*i%3==0};case W.PATTERN110:return function(o,i){return(o*i%2+o*i%3)%2==0};case W.PATTERN111:return function(o,i){return(o*i%3+(o+i)%2)%2==0};default:throw"bad maskPattern:"+a}},s.getErrorCorrectPolynomial=function(a){let o=pe([1],0);for(let i=0;i<a;i+=1)o=o.multiply(pe([1,G.gexp(i)],0));return o},s.getLengthInBits=function(a,o){if(1<=o&&o<10)switch(a){case I.MODE_NUMBER:return 10;case I.MODE_ALPHA_NUM:return 9;case I.MODE_8BIT_BYTE:return 8;case I.MODE_KANJI:return 8;default:throw"mode:"+a}else if(o<27)switch(a){case I.MODE_NUMBER:return 12;case I.MODE_ALPHA_NUM:return 11;case I.MODE_8BIT_BYTE:return 16;case I.MODE_KANJI:return 10;default:throw"mode:"+a}else if(o<41)switch(a){case I.MODE_NUMBER:return 14;case I.MODE_ALPHA_NUM:return 13;case I.MODE_8BIT_BYTE:return 16;case I.MODE_KANJI:return 12;default:throw"mode:"+a}else throw"type:"+o},s.getLostPoint=function(a){let o=a.getModuleCount(),i=0;for(let h=0;h<o;h+=1)for(let d=0;d<o;d+=1){let b=0,k=a.isDark(h,d);for(let T=-1;T<=1;T+=1)if(!(h+T<0||o<=h+T))for(let F=-1;F<=1;F+=1)d+F<0||o<=d+F||T==0&&F==0||k==a.isDark(h+T,d+F)&&(b+=1);b>5&&(i+=3+b-5)}for(let h=0;h<o-1;h+=1)for(let d=0;d<o-1;d+=1){let b=0;a.isDark(h,d)&&(b+=1),a.isDark(h+1,d)&&(b+=1),a.isDark(h,d+1)&&(b+=1),a.isDark(h+1,d+1)&&(b+=1),(b==0||b==4)&&(i+=3)}for(let h=0;h<o;h+=1)for(let d=0;d<o-6;d+=1)a.isDark(h,d)&&!a.isDark(h,d+1)&&a.isDark(h,d+2)&&a.isDark(h,d+3)&&a.isDark(h,d+4)&&!a.isDark(h,d+5)&&a.isDark(h,d+6)&&(i+=40);for(let h=0;h<o;h+=1)for(let d=0;d<o-6;d+=1)a.isDark(d,h)&&!a.isDark(d+1,h)&&a.isDark(d+2,h)&&a.isDark(d+3,h)&&a.isDark(d+4,h)&&!a.isDark(d+5,h)&&a.isDark(d+6,h)&&(i+=40);let l=0;for(let h=0;h<o;h+=1)for(let d=0;d<o;d+=1)a.isDark(d,h)&&(l+=1);let w=Math.abs(100*l/o/o-50)/5;return i+=w*10,i},s})(),G=(function(){let e=new Array(256),t=new Array(256);for(let r=0;r<8;r+=1)e[r]=1<<r;for(let r=8;r<256;r+=1)e[r]=e[r-4]^e[r-5]^e[r-6]^e[r-8];for(let r=0;r<255;r+=1)t[e[r]]=r;let n={};return n.glog=function(r){if(r<1)throw"glog("+r+")";return t[r]},n.gexp=function(r){for(;r<0;)r+=255;for(;r>=256;)r-=255;return e[r]},n})(),pe=function(e,t){if(typeof e.length>"u")throw e.length+"/"+t;let n=(function(){let s=0;for(;s<e.length&&e[s]==0;)s+=1;let c=new Array(e.length-s+t);for(let a=0;a<e.length-s;a+=1)c[a]=e[a+s];return c})(),r={};return r.getAt=function(s){return n[s]},r.getLength=function(){return n.length},r.multiply=function(s){let c=new Array(r.getLength()+s.getLength()-1);for(let a=0;a<r.getLength();a+=1)for(let o=0;o<s.getLength();o+=1)c[a+o]^=G.gexp(G.glog(r.getAt(a))+G.glog(s.getAt(o)));return pe(c,0)},r.mod=function(s){if(r.getLength()-s.getLength()<0)return r;let c=G.glog(r.getAt(0))-G.glog(s.getAt(0)),a=new Array(r.getLength());for(let o=0;o<r.getLength();o+=1)a[o]=r.getAt(o);for(let o=0;o<s.getLength();o+=1)a[o]^=G.gexp(G.glog(s.getAt(o))+c);return pe(a,0).mod(s)},r},Ft=(function(){let e=[[1,26,19],[1,26,16],[1,26,13],[1,26,9],[1,44,34],[1,44,28],[1,44,22],[1,44,16],[1,70,55],[1,70,44],[2,35,17],[2,35,13],[1,100,80],[2,50,32],[2,50,24],[4,25,9],[1,134,108],[2,67,43],[2,33,15,2,34,16],[2,33,11,2,34,12],[2,86,68],[4,43,27],[4,43,19],[4,43,15],[2,98,78],[4,49,31],[2,32,14,4,33,15],[4,39,13,1,40,14],[2,121,97],[2,60,38,2,61,39],[4,40,18,2,41,19],[4,40,14,2,41,15],[2,146,116],[3,58,36,2,59,37],[4,36,16,4,37,17],[4,36,12,4,37,13],[2,86,68,2,87,69],[4,69,43,1,70,44],[6,43,19,2,44,20],[6,43,15,2,44,16],[4,101,81],[1,80,50,4,81,51],[4,50,22,4,51,23],[3,36,12,8,37,13],[2,116,92,2,117,93],[6,58,36,2,59,37],[4,46,20,6,47,21],[7,42,14,4,43,15],[4,133,107],[8,59,37,1,60,38],[8,44,20,4,45,21],[12,33,11,4,34,12],[3,145,115,1,146,116],[4,64,40,5,65,41],[11,36,16,5,37,17],[11,36,12,5,37,13],[5,109,87,1,110,88],[5,65,41,5,66,42],[5,54,24,7,55,25],[11,36,12,7,37,13],[5,122,98,1,123,99],[7,73,45,3,74,46],[15,43,19,2,44,20],[3,45,15,13,46,16],[1,135,107,5,136,108],[10,74,46,1,75,47],[1,50,22,15,51,23],[2,42,14,17,43,15],[5,150,120,1,151,121],[9,69,43,4,70,44],[17,50,22,1,51,23],[2,42,14,19,43,15],[3,141,113,4,142,114],[3,70,44,11,71,45],[17,47,21,4,48,22],[9,39,13,16,40,14],[3,135,107,5,136,108],[3,67,41,13,68,42],[15,54,24,5,55,25],[15,43,15,10,44,16],[4,144,116,4,145,117],[17,68,42],[17,50,22,6,51,23],[19,46,16,6,47,17],[2,139,111,7,140,112],[17,74,46],[7,54,24,16,55,25],[34,37,13],[4,151,121,5,152,122],[4,75,47,14,76,48],[11,54,24,14,55,25],[16,45,15,14,46,16],[6,147,117,4,148,118],[6,73,45,14,74,46],[11,54,24,16,55,25],[30,46,16,2,47,17],[8,132,106,4,133,107],[8,75,47,13,76,48],[7,54,24,22,55,25],[22,45,15,13,46,16],[10,142,114,2,143,115],[19,74,46,4,75,47],[28,50,22,6,51,23],[33,46,16,4,47,17],[8,152,122,4,153,123],[22,73,45,3,74,46],[8,53,23,26,54,24],[12,45,15,28,46,16],[3,147,117,10,148,118],[3,73,45,23,74,46],[4,54,24,31,55,25],[11,45,15,31,46,16],[7,146,116,7,147,117],[21,73,45,7,74,46],[1,53,23,37,54,24],[19,45,15,26,46,16],[5,145,115,10,146,116],[19,75,47,10,76,48],[15,54,24,25,55,25],[23,45,15,25,46,16],[13,145,115,3,146,116],[2,74,46,29,75,47],[42,54,24,1,55,25],[23,45,15,28,46,16],[17,145,115],[10,74,46,23,75,47],[10,54,24,35,55,25],[19,45,15,35,46,16],[17,145,115,1,146,116],[14,74,46,21,75,47],[29,54,24,19,55,25],[11,45,15,46,46,16],[13,145,115,6,146,116],[14,74,46,23,75,47],[44,54,24,7,55,25],[59,46,16,1,47,17],[12,151,121,7,152,122],[12,75,47,26,76,48],[39,54,24,14,55,25],[22,45,15,41,46,16],[6,151,121,14,152,122],[6,75,47,34,76,48],[46,54,24,10,55,25],[2,45,15,64,46,16],[17,152,122,4,153,123],[29,74,46,14,75,47],[49,54,24,10,55,25],[24,45,15,46,46,16],[4,152,122,18,153,123],[13,74,46,32,75,47],[48,54,24,14,55,25],[42,45,15,32,46,16],[20,147,117,4,148,118],[40,75,47,7,76,48],[43,54,24,22,55,25],[10,45,15,67,46,16],[19,148,118,6,149,119],[18,75,47,31,76,48],[34,54,24,34,55,25],[20,45,15,61,46,16]],t=function(s,c){let a={};return a.totalCount=s,a.dataCount=c,a},n={},r=function(s,c){switch(c){case me.L:return e[(s-1)*4+0];case me.M:return e[(s-1)*4+1];case me.Q:return e[(s-1)*4+2];case me.H:return e[(s-1)*4+3];default:return}};return n.getRSBlocks=function(s,c){let a=r(s,c);if(typeof a>"u")throw"bad rs block @ typeNumber:"+s+"/errorCorrectionLevel:"+c;let o=a.length/3,i=[];for(let l=0;l<o;l+=1){let w=a[l*3+0],h=a[l*3+1],d=a[l*3+2];for(let b=0;b<w;b+=1)i.push(t(h,d))}return i},n})(),kt=function(){let e=[],t=0,n={};return n.getBuffer=function(){return e},n.getAt=function(r){let s=Math.floor(r/8);return(e[s]>>>7-r%8&1)==1},n.put=function(r,s){for(let c=0;c<s;c+=1)n.putBit((r>>>s-c-1&1)==1)},n.getLengthInBits=function(){return t},n.putBit=function(r){let s=Math.floor(t/8);e.length<=s&&e.push(0),r&&(e[s]|=128>>>t%8),t+=1},n},Lr=function(e){let t=I.MODE_NUMBER,n=e,r={};r.getMode=function(){return t},r.getLength=function(a){return n.length},r.write=function(a){let o=n,i=0;for(;i+2<o.length;)a.put(s(o.substring(i,i+3)),10),i+=3;i<o.length&&(o.length-i==1?a.put(s(o.substring(i,i+1)),4):o.length-i==2&&a.put(s(o.substring(i,i+2)),7))};let s=function(a){let o=0;for(let i=0;i<a.length;i+=1)o=o*10+c(a.charAt(i));return o},c=function(a){if("0"<=a&&a<="9")return a.charCodeAt(0)-48;throw"illegal char :"+a};return r},Br=function(e){let t=I.MODE_ALPHA_NUM,n=e,r={};r.getMode=function(){return t},r.getLength=function(c){return n.length},r.write=function(c){let a=n,o=0;for(;o+1<a.length;)c.put(s(a.charAt(o))*45+s(a.charAt(o+1)),11),o+=2;o<a.length&&c.put(s(a.charAt(o)),6)};let s=function(c){if("0"<=c&&c<="9")return c.charCodeAt(0)-48;if("A"<=c&&c<="Z")return c.charCodeAt(0)-65+10;switch(c){case" ":return 36;case"$":return 37;case"%":return 38;case"*":return 39;case"+":return 40;case"-":return 41;case".":return 42;case"/":return 43;case":":return 44;default:throw"illegal char :"+c}};return r},Sr=function(e){let t=I.MODE_8BIT_BYTE,n=e,r=ee.stringToBytes(e),s={};return s.getMode=function(){return t},s.getLength=function(c){return r.length},s.write=function(c){for(let a=0;a<r.length;a+=1)c.put(r[a],8)},s},Fr=function(e){let t=I.MODE_KANJI,n=e,r=ee.stringToBytes;(function(a,o){let i=r(a);if(i.length!=2||(i[0]<<8|i[1])!=o)throw"sjis not supported."})("\u53CB",38726);let s=r(e),c={};return c.getMode=function(){return t},c.getLength=function(a){return~~(s.length/2)},c.write=function(a){let o=s,i=0;for(;i+1<o.length;){let l=(255&o[i])<<8|255&o[i+1];if(33088<=l&&l<=40956)l-=33088;else if(57408<=l&&l<=60351)l-=49472;else throw"illegal char at "+(i+1)+"/"+l;l=(l>>>8&255)*192+(l&255),a.put(l,13),i+=2}if(i<o.length)throw"illegal char at "+(i+1)},c},$t=function(){let e=[],t={};return t.writeByte=function(n){e.push(n&255)},t.writeShort=function(n){t.writeByte(n),t.writeByte(n>>>8)},t.writeBytes=function(n,r,s){r=r||0,s=s||n.length;for(let c=0;c<s;c+=1)t.writeByte(n[c+r])},t.writeString=function(n){for(let r=0;r<n.length;r+=1)t.writeByte(n.charCodeAt(r))},t.toByteArray=function(){return e},t.toString=function(){let n="";n+="[";for(let r=0;r<e.length;r+=1)r>0&&(n+=","),n+=e[r];return n+="]",n},t},kr=function(){let e=0,t=0,n=0,r="",s={},c=function(o){r+=String.fromCharCode(a(o&63))},a=function(o){if(o<0)throw"n:"+o;if(o<26)return 65+o;if(o<52)return 97+(o-26);if(o<62)return 48+(o-52);if(o==62)return 43;if(o==63)return 47;throw"n:"+o};return s.writeByte=function(o){for(e=e<<8|o&255,t+=8,n+=1;t>=6;)c(e>>>t-6),t-=6},s.flush=function(){if(t>0&&(c(e<<6-t),e=0,t=0),n%3!=0){let o=3-n%3;for(let i=0;i<o;i+=1)r+="="}},s.toString=function(){return r},s},$r=function(e){let t=e,n=0,r=0,s=0,c={};c.read=function(){for(;s<8;){if(n>=t.length){if(s==0)return-1;throw"unexpected end of file./"+s}let i=t.charAt(n);if(n+=1,i=="=")return s=0,-1;if(i.match(/^\s$/))continue;r=r<<6|a(i.charCodeAt(0)),s+=6}let o=r>>>s-8&255;return s-=8,o};let a=function(o){if(65<=o&&o<=90)return o-65;if(97<=o&&o<=122)return o-97+26;if(48<=o&&o<=57)return o-48+52;if(o==43)return 62;if(o==47)return 63;throw"c:"+o};return c},Nr=function(e,t){let n=e,r=t,s=new Array(e*t),c={};c.setPixel=function(l,w,h){s[w*n+l]=h},c.write=function(l){l.writeString("GIF87a"),l.writeShort(n),l.writeShort(r),l.writeByte(128),l.writeByte(0),l.writeByte(0),l.writeByte(0),l.writeByte(0),l.writeByte(0),l.writeByte(255),l.writeByte(255),l.writeByte(255),l.writeString(","),l.writeShort(0),l.writeShort(0),l.writeShort(n),l.writeShort(r),l.writeByte(0);let w=2,h=o(w);l.writeByte(w);let d=0;for(;h.length-d>255;)l.writeByte(255),l.writeBytes(h,d,255),d+=255;l.writeByte(h.length-d),l.writeBytes(h,d,h.length-d),l.writeByte(0),l.writeString(";")};let a=function(l){let w=l,h=0,d=0,b={};return b.write=function(k,T){if(k>>>T)throw"length over";for(;h+T>=8;)w.writeByte(255&(k<<h|d)),T-=8-h,k>>>=8-h,d=0,h=0;d=k<<h|d,h=h+T},b.flush=function(){h>0&&w.writeByte(d)},b},o=function(l){let w=1<<l,h=(1<<l)+1,d=l+1,b=i();for(let S=0;S<w;S+=1)b.add(String.fromCharCode(S));b.add(String.fromCharCode(w)),b.add(String.fromCharCode(h));let k=$t(),T=a(k);T.write(w,d);let F=0,$=String.fromCharCode(s[F]);for(F+=1;F<s.length;){let S=String.fromCharCode(s[F]);F+=1,b.contains($+S)?$=$+S:(T.write(b.indexOf($),d),b.size()<4095&&(b.size()==1<<d&&(d+=1),b.add($+S)),$=S)}return T.write(b.indexOf($),d),T.write(h,d),T.flush(),k.toByteArray()},i=function(){let l={},w=0,h={};return h.add=function(d){if(h.contains(d))throw"dup key:"+d;l[d]=w,w+=1},h.size=function(){return w},h.indexOf=function(d){return l[d]},h.contains=function(d){return typeof l[d]<"u"},h};return c},Mr=function(e,t,n){let r=Nr(e,t);for(let o=0;o<t;o+=1)for(let i=0;i<e;i+=1)r.setPixel(i,o,n(i,o));let s=$t();r.write(s);let c=kr(),a=s.toByteArray();for(let o=0;o<a.length;o+=1)c.writeByte(a[o]);return c.flush(),"data:image/gif;base64,"+c},Nt=ee,Hn=ee.stringToBytes;var Ir=[14,26,42,62,84,106,122,152,180,213];function Pr(e){let t=Ir.findIndex(n=>e.length+3<=n);return t===-1?10:t+1}var ge=new Map;function Le(e){let t=ge.get(e);if(t)return t;let n=Nt(Pr(e),"M");n.addData(e),n.make();let r=n.getModuleCount(),s="";for(let a=0;a<r;a++){let o=0;for(;o<r;){if(!n.isDark(a,o)){o++;continue}let i=o;for(;o<r&&n.isDark(a,o);)o++;s+=`M${i} ${a}h${o-i}v1H${i}z`}}let c={size:r,path:s};if(ge.size>400){let a=ge.keys().next().value;a!==void 0&&ge.delete(a)}return ge.set(e,c),c}var Te="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";function Or(e=10){let t=Math.max(0,e|0);if(t===0)return"";let n="";if(typeof crypto<"u"&&typeof crypto.getRandomValues=="function"){let r=new Uint32Array(t);crypto.getRandomValues(r);for(let s=0;s<t;s++)n+=Te[r[s]%Te.length]}else for(let r=0;r<t;r++)n+=Te[Math.floor(Math.random()*Te.length)];return n}function Be(e,t,n=!1){return!n||t.toUpperCase()==="UNIQUE"?e:`${e}-${Or(10)}`}var Se={zoom:100,x:50,y:50,flipX:!1};var Mt="ac-card-renderer-styles",It="ac-card-renderer-fonts",vr="/assets/card-renderer";function Pt(e){return(e&&e.trim()?e:vr).replace(/\/+$/,"")}function Ot(e){return e.replace(/[&<>"']/g,t=>{switch(t){case"&":return"&amp;";case"<":return"&lt;";case">":return"&gt;";case'"':return"&quot;";default:return"&#39;"}})}function Fe(e){let t=Number.isFinite(e?.zoom)?Math.min(300,Math.max(100,Number(e.zoom))):Se.zoom,n=Number.isFinite(e?.x)?Math.min(100,Math.max(0,Number(e.x))):Se.x,r=Number.isFinite(e?.y)?Math.min(100,Math.max(0,Number(e.y))):Se.y,s=!!e?.flipX;return{zoom:t,x:n,y:r,flipX:s}}function we(e){let t=Pt(e);return`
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
`}var ye=`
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
  line-height: 1.24;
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
  inset: 1.4%;
  border-radius: 3.4% / 2.45%;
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

.ac-card-frame-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: fill;
  z-index: 2;
  pointer-events: none;
}

.ac-card-cost {
  position: absolute;
  z-index: 3;
  transform: translate(-50%, -50%);
  font-weight: 800;
  color: #ffffff;
  text-shadow: 0 0.672cqw 1.344cqw rgba(0, 0, 0, 0.72);
  line-height: 1;
  white-space: nowrap;
  pointer-events: none;
}

.ac-card-cost--main {
  left: 10.3%;
  top: 8.25%;
  font-size: 7.796cqw;
}

.ac-card-cost--recall {
  left: 17.3%;
  top: 12%;
  font-size: 6.452cqw;
}

.ac-card-title {
  position: absolute;
  z-index: 3;
  left: 20%;
  right: 16%;
  transform: translateY(-50%);
  text-align: center;
  font-weight: 800;
  font-size: 3.6cqw;
  letter-spacing: 0.015em;
  text-transform: uppercase;
  color: #ffffff;
  text-shadow: 0 0.12cqw 0.28cqw rgba(0, 0, 0, 0.55);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}

.ac-card-face.is-hero .ac-card-title,
.ac-card-face.is-permanent .ac-card-title {
  left: 14%;
  right: 14%;
}

.ac-card-face.is-unique .ac-card-title {
  text-shadow: 0 0.14cqw 0.42cqw rgba(0, 0, 0, 0.78);
}

.ac-card-type {
  position: absolute;
  z-index: 3;
  left: 20%;
  right: 16%;
  transform: translateY(-50%);
  text-align: center;
  font-weight: 800;
  font-size: 2.35cqw;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  color: #141414;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}

.ac-card-face.is-hero .ac-card-type,
.ac-card-face.is-permanent .ac-card-type {
  left: 14%;
  right: 14%;
}

.ac-card-biomes {
  position: absolute;
  z-index: 3;
  left: 0;
  top: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.ac-card-biome-row {
  position: absolute;
  left: 4.5%;
  width: 15.8cqw;
  height: 6.43cqw;
  transform: translateY(-50%);
}

.ac-card-biome-row--f { top: 24.4%; }
.ac-card-biome-row--m { top: 30.3%; }
.ac-card-biome-row--o { top: 36.2%; }

.ac-card-biome-svg {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.ac-card-biome-val {
  position: absolute;
  top: 50%;
  left: 53%;
  transform: translate(-50%, -50%);
  font-weight: 800;
  font-size: 4.1cqw;
  line-height: 1;
  color: #ffffff;
  text-shadow: 0 0.14cqw 0.3cqw rgba(0, 0, 0, 0.55);
}

.ac-card-biome-row--zero .ac-card-biome-val {
  left: 41%;
  font-size: 3.4cqw;
  color: rgba(255, 255, 255, 0.85);
}

.ac-card-hero-stats {
  position: absolute;
  z-index: 3;
  left: 0;
  right: 0;
  top: 64.9%;
  transform: translateY(-50%);
  pointer-events: none;
}

.ac-card-hero-slot-group {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  align-items: center;
  gap: 0.55cqw;
}

.ac-card-hero-slot-group--reserve {
  left: 21%;
  width: 22.5%;
  justify-content: center;
}

.ac-card-hero-slot-group--landmarks {
  left: 56.5%;
  width: 22.5%;
  justify-content: center;
}

.ac-card-hero-slot-label {
  font-size: 1.55cqw;
  font-weight: 800;
  letter-spacing: 0.04em;
  color: rgba(255, 255, 255, 0.92);
  text-transform: uppercase;
  margin-right: 0.25cqw;
}

.ac-card-hero-slots {
  display: flex;
  align-items: center;
  gap: 0.4cqw;
}

.ac-card-hero-rect {
  display: block;
  width: 1.65cqw;
  height: 2.55cqw;
  border-radius: 0.26cqw;
  background: #ffffff;
  box-shadow: 0 0.08cqw 0.2cqw rgba(0, 0, 0, 0.4);
}

.ac-card-effects {
  position: absolute;
  z-index: 3;
  right: 8%;
  height: auto;
  overflow: hidden;
  font-weight: 400;
  line-height: 1.24;
  pointer-events: none;
}

.ac-card-effects p {
  margin: 0 0 0.34em;
}

.ac-card-effects p:last-child {
  margin-bottom: 0;
}

.ac-card-effects .b {
  font-weight: 800;
}

.ac-card-effects .i {
  font-style: italic;
}

.ac-card-effects .u {
  text-decoration: underline;
  text-underline-offset: 0.14em;
}

.ac-card-effects .gold {
  color: #c37424;
  font-weight: 800;
}

.ac-card-effects .glyph {
  font-family: 'alteredicons', sans-serif;
  display: inline-block;
  line-height: 1;
  vertical-align: -0.06em;
}

.ac-card-effects .num {
  font-family: 'NotoSansSymbols-circled', 'HapticPro', sans-serif;
  display: inline-block;
  line-height: 1;
}

.ac-card-qr-spacer-top {
  float: right;
  width: 0;
}

.ac-card-qr-spacer {
  float: right;
  clear: right;
  width: 21cqw;
  height: 24cqw;
}

.ac-card-echo {
  position: absolute;
  z-index: 3;
  left: 7%;
  right: 26.5%;
  top: 79.8%;
  bottom: 6.2%;
  display: flex;
  align-items: center;
  color: #ffffff;
  font-weight: 400;
  line-height: 1.22;
  overflow: hidden;
  pointer-events: none;
}

.ac-card-echo-inner {
  width: 100%;
}

.ac-card-echo p {
  margin: 0 0 0.25em;
}

.ac-card-echo p:last-child {
  margin-bottom: 0;
}

.ac-card-echo .b { font-weight: 800; }
.ac-card-echo .i { font-style: italic; }
.ac-card-echo .u { text-decoration: underline; text-underline-offset: 0.14em; }
.ac-card-echo .glyph {
  font-family: 'alteredicons', sans-serif;
  display: inline-block;
  line-height: 1;
  vertical-align: -0.06em;
}
.ac-card-echo .num {
  font-family: 'NotoSansSymbols-circled', 'HapticPro', sans-serif;
  display: inline-block;
  line-height: 1;
}

.ac-card-qr {
  position: absolute;
  z-index: 3;
  left: 84.5%;
  top: 86.4%;
  width: 17.6cqw;
  aspect-ratio: 1;
  transform: translate(-50%, -50%);
  display: grid;
  place-items: center;
  padding: 0.7cqw;
  background: #ffffff;
  border-radius: 1.1cqw;
  pointer-events: none;
}

.ac-card-qr svg {
  display: block;
  width: 100%;
  height: 100%;
  shape-rendering: crispEdges;
}

.ac-card-foot {
  position: absolute;
  z-index: 3;
  left: 7%;
  right: 7%;
  bottom: 2.3%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1.4cqw;
  font-size: 1.55cqw;
  font-weight: 800;
  color: rgba(255, 255, 255, 0.92);
  text-shadow: 0 0.08cqw 0.2cqw rgba(0, 0, 0, 0.7);
  pointer-events: none;
}

.ac-card-foot-left {
  display: flex;
  align-items: center;
  gap: 0.9cqw;
  min-width: 0;
}

.ac-card-set-logo {
  display: block;
  height: 2.3cqw;
  width: auto;
  max-width: 5cqw;
  object-fit: contain;
  filter: brightness(0) invert(1);
}

.ac-card-set-logo.is-custom {
  filter: none;
}

.ac-card-collector {
  white-space: nowrap;
}

.ac-card-foot-right {
  display: flex;
  align-items: center;
  gap: 1.4cqw;
  white-space: nowrap;
}

.ac-card-pen {
  font-family: 'alteredicons', sans-serif;
  margin-right: 0.35em;
  font-weight: normal;
}
`;function ke(e,t){let n=e??(typeof document<"u"?document:void 0);if(n?.head){if(!n.getElementById(Mt)){let r=n.createElement("style");r.id=Mt,r.textContent=ye,n.head.appendChild(r)}if(!n.getElementById(It)){let r=n.createElement("style");r.id=It,r.textContent=we(t),n.head.appendChild(r)}}}async function vt(e){ke(void 0,e),!(typeof document>"u"||!("fonts"in document)||typeof document.fonts?.load!="function")&&await Promise.allSettled([document.fonts.load("400 24px HapticPro"),document.fonts.load("800 24px HapticPro"),document.fonts.load("24px alteredicons"),document.fonts.load("24px NotoSansSymbols-circled")])}function Dt(e){return e?typeof e=="string"?{url:e,revoke:!1}:typeof URL<"u"&&typeof URL.createObjectURL=="function"?{url:URL.createObjectURL(e),revoke:!0}:null:null}function Dr(e,t,n){let r=0,s=!1,c=()=>{s||(s=!0,e.classList.remove("is-loading"),n?.())},a=()=>{if(r>=t.length){c();return}let o=t[r++];if(!o){a();return}e.src=o,e.complete&&e.naturalWidth>0&&c()};e.addEventListener("load",c,{once:!0}),e.addEventListener("error",()=>{r<t.length?a():c()}),a()}function Ur(e){let{size:t,path:n}=Le(e);return`<svg viewBox="0 0 ${t} ${t}" xmlns="http://www.w3.org/2000/svg" aria-label="${Ot(e)}"><path d="${n}" fill="#000000"/></svg>`}function Yr(e,t){let n=e.displayPowers?.[t];if(n!=null&&n!==""){let s=Number(n);if(Number.isFinite(s))return Math.max(0,Math.round(s))}let r=t==="forest"?e.forestPower:t==="mountain"?e.mountainPower:e.oceanPower;return Number.isFinite(r)?Math.max(0,Math.round(Number(r))):0}function Hr(e,t,n){let r=Dt(t.setLogoSource);if(r)return{sources:[r.url],isCustom:!0,revokeUrl:r.revoke?r.url:void 0};let s=dt(e.set,{cdnUrl:t.cdnUrl,communityCdnUrl:t.communityCdnUrl}),c=(e.set?.reference??le(e.reference??"")).toUpperCase(),a=[];return s&&a.push(s),c&&xt.has(c)&&a.push(`${n}/logos/${c}.svg`),a.push(`${n}/logos/Altered-Swirl.svg`),{sources:a,isCustom:!!s}}function Z(e,t={},n){let r=n??document,s=Pt(t.assetsBaseUrl);ke(r,s);let c=V(t.locale??e.forge?.lang),a=Ve(e),o=ue(e),i=de(e,c),l=he[i],w=Ae(i),h=Fe(t.bgTransform??e.artConfig??e.forge?.bgTransform),d=r.createElement("div");d.className="ac-card-face",l.blackBleed&&d.classList.add("is-black-bleed"),o==="UNIQUE"&&d.classList.add("is-unique"),l.category==="hero"&&d.classList.add("is-hero"),(l.category==="landpermanent"||l.category==="exppermanent")&&d.classList.add("is-permanent"),d.dataset.reference=e.reference??"",d.dataset.frameType=i,d.dataset.locale=c;let b=[],k=[],T=(E,B)=>{k.push(new Promise(M=>{Dr(E,B,M)}))},F=r.createElement("div");F.className="ac-card-art-stage";let $=r.createElement("div");$.className="ac-card-art-pan";let S=r.createElement("img");S.className="ac-card-art-img is-loading",S.alt=O(e.name,c),S.crossOrigin="anonymous",S.decoding="async",t.eager&&S.setAttribute("fetchpriority","high");let q=E=>{let B=Fe(E);$.style.transformOrigin=`${B.x}% ${B.y}%`,$.style.transform=`scale(${B.zoom/100})`,S.style.objectPosition=`${B.flipX?100-B.x:B.x}% ${B.y}%`,S.style.transform=B.flipX?"scaleX(-1)":"none"};q(h);let X=Dt(t.illustrationSource),v;X?(X.revoke&&b.push(X.url),v=[X.url]):(v=Re(e,w,{cdnUrl:t.cdnUrl,communityCdnUrl:t.communityCdnUrl,locale:c}),v.push(`${s}/img/ALT_OFFICIAL_CARDBACK.png`)),T(S,v),$.appendChild(S),F.appendChild($),d.appendChild(F);let D=r.createElement("img");D.className="ac-card-frame-img",D.alt="",D.crossOrigin="anonymous",D.decoding="async";let u=`${s}/${Rt(a,i)}`;if(T(D,[u]),d.appendChild(D),l.showCosts){if(e.mainCost!==void 0&&e.mainCost!==null){let E=r.createElement("div");E.className="ac-card-cost ac-card-cost--main",E.textContent=String(e.mainCost),d.appendChild(E)}if(e.recallCost!==void 0&&e.recallCost!==null){let E=r.createElement("div");E.className="ac-card-cost ac-card-cost--recall",E.textContent=String(e.recallCost),d.appendChild(E)}}let g=r.createElement("div");g.className="ac-card-title",g.style.top=`${l.cardNameY}%`,g.textContent=O(e.name,c),d.appendChild(g);let f=Bt(e,c);if(f){let E=r.createElement("div");E.className="ac-card-type",E.style.top=`${l.cardTypeY}%`,E.textContent=f,d.appendChild(E)}if(l.showBiomes){let E=Qe.map(H=>Yr(e,H.key)),B=At(E),M=r.createElement("div");M.className="ac-card-biomes",Qe.forEach((H,K)=>{let De=B[K],ae=r.createElement("div");ae.className=`ac-card-biome-row ac-card-biome-row--${H.row}`,De==="zero"&&ae.classList.add("ac-card-biome-row--zero");let ce=r.createElement("img");ce.className="ac-card-biome-svg",ce.alt=H.label,ce.crossOrigin="anonymous",T(ce,[`${s}/biomes/ALT_COMPONENT_${H.file}_${Tt[De]}.svg`]);let Ue=r.createElement("span");Ue.className="ac-card-biome-val",Ue.textContent=String(E[K]),ae.appendChild(ce),ae.appendChild(Ue),M.appendChild(ae)}),d.appendChild(M)}if(l.showHeroStats){let E=r.createElement("div");E.className="ac-card-hero-stats";let B=Math.max(0,Math.min(8,Number(e.reserve??2))),M=Math.max(0,Math.min(8,Number(e.permanent??2))),H=r.createElement("div");H.className="ac-card-hero-slot-group ac-card-hero-slot-group--reserve",H.innerHTML=`<span class="ac-card-hero-slot-label">RES</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(B)}</span>`;let K=r.createElement("div");K.className="ac-card-hero-slot-group ac-card-hero-slot-group--landmarks",K.innerHTML=`<span class="ac-card-hero-slot-label">PERM</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(M)}</span>`,E.appendChild(H),E.appendChild(K),d.appendChild(E)}let{main:p,echo:m}=gt(e,c);if(p.length>0){let E=Xe(p),B=yt(E),M=r.createElement("div");M.className="ac-card-effects",M.style.left=`${l.effectsX}%`,M.style.top=`${l.effectsY}%`,M.style.bottom=l.hasEchoBox?"21.5%":"5.5%",M.style.color=l.effectsColor,M.style.fontSize=`${(B/U*100).toFixed(3)}cqw`;let H="";l.hasEchoBox||(H=`<span class="ac-card-qr-spacer-top" style="height:${(Math.max(0,79-l.effectsY)*(j/U)).toFixed(2)}cqw"></span><span class="ac-card-qr-spacer"></span>`),M.innerHTML=H+qe(p),d.appendChild(M)}if(l.hasEchoBox&&m.length>0){let E=_t(Xe(m)),B=r.createElement("div");B.className="ac-card-echo",B.style.fontSize=`${(E/U*100).toFixed(3)}cqw`,B.innerHTML=`<div class="ac-card-echo-inner">${qe(m)}</div>`,d.appendChild(B)}let y=Be(e.reference??"",o,t.qrNonce??!1),_=r.createElement("div");_.className="ac-card-qr",_.innerHTML=Ur(y),d.appendChild(_);let x=r.createElement("div");x.className="ac-card-foot";let R=r.createElement("div");R.className="ac-card-foot-left";let L=Hr(e,t,s);L.revokeUrl&&b.push(L.revokeUrl);let C=r.createElement("img");C.className="ac-card-set-logo"+(L.isCustom?" is-custom":""),C.alt=e.set?.reference??le(e.reference??""),C.crossOrigin="anonymous",T(C,L.sources),R.appendChild(C);let A=r.createElement("span");A.className="ac-card-collector",A.textContent=Lt(e),R.appendChild(A);let N=r.createElement("div");N.className="ac-card-foot-right";let J=St(e);if(J){let E=r.createElement("span");E.className="ac-card-artist",E.innerHTML=`<span class="ac-card-pen" aria-hidden="true">${mt}</span>${Ot(J)}`,N.appendChild(E)}let be=r.createElement("span");be.className="ac-card-credit",be.textContent=t.footerCredit??"Altered Fan Content",N.appendChild(be),x.appendChild(R),x.appendChild(N),d.appendChild(x);let Ee=Promise.allSettled(k).then(()=>{d.dataset.ready="true",t.onReady?.()});return{element:d,ready:Ee,updateBgTransform:q,cleanup:()=>{for(let E of b)try{URL.revokeObjectURL(E)}catch{}}}}function Ut(e,t){if(e.match(/^[a-z]+:\/\//i))return e;if(e.match(/^\/\//))return window.location.protocol+e;if(e.match(/^[a-z]+:/i))return e;let n=document.implementation.createHTMLDocument(),r=n.createElement("base"),s=n.createElement("a");return n.head.appendChild(r),n.body.appendChild(s),t&&(r.href=t),s.href=e,s.href}var Yt=(()=>{let e=0,t=()=>`0000${(Math.random()*36**4<<0).toString(36)}`.slice(-4);return()=>(e+=1,`u${t()}${e}`)})();function z(e){let t=[];for(let n=0,r=e.length;n<r;n++)t.push(e[n]);return t}var te=null;function Ne(e={}){return te||(e.includeStyleProperties?(te=e.includeStyleProperties,te):(te=z(window.getComputedStyle(document.documentElement)),te))}function $e(e,t){let r=(e.ownerDocument.defaultView||window).getComputedStyle(e).getPropertyValue(t);return r?parseFloat(r.replace("px","")):0}function qr(e){let t=$e(e,"border-left-width"),n=$e(e,"border-right-width");return e.clientWidth+t+n}function Xr(e){let t=$e(e,"border-top-width"),n=$e(e,"border-bottom-width");return e.clientHeight+t+n}function Ge(e,t={}){let n=t.width||qr(e),r=t.height||Xr(e);return{width:n,height:r}}function Ht(){let e,t;try{t=process}catch{}let n=t&&t.env?t.env.devicePixelRatio:null;return n&&(e=parseInt(n,10),Number.isNaN(e)&&(e=1)),e||window.devicePixelRatio||1}var Y=16384;function qt(e){(e.width>Y||e.height>Y)&&(e.width>Y&&e.height>Y?e.width>e.height?(e.height*=Y/e.width,e.width=Y):(e.width*=Y/e.height,e.height=Y):e.width>Y?(e.height*=Y/e.width,e.width=Y):(e.width*=Y/e.height,e.height=Y))}function re(e){return new Promise((t,n)=>{let r=new Image;r.onload=()=>{r.decode().then(()=>{requestAnimationFrame(()=>t(r))})},r.onerror=n,r.crossOrigin="anonymous",r.decoding="async",r.src=e})}async function jr(e){return Promise.resolve().then(()=>new XMLSerializer().serializeToString(e)).then(encodeURIComponent).then(t=>`data:image/svg+xml;charset=utf-8,${t}`)}async function Xt(e,t,n){let r="http://www.w3.org/2000/svg",s=document.createElementNS(r,"svg"),c=document.createElementNS(r,"foreignObject");return s.setAttribute("width",`${t}`),s.setAttribute("height",`${n}`),s.setAttribute("viewBox",`0 0 ${t} ${n}`),c.setAttribute("width","100%"),c.setAttribute("height","100%"),c.setAttribute("x","0"),c.setAttribute("y","0"),c.setAttribute("externalResourcesRequired","true"),s.appendChild(c),c.appendChild(e),jr(s)}var P=(e,t)=>{if(e instanceof t)return!0;let n=Object.getPrototypeOf(e);return n===null?!1:n.constructor.name===t.name||P(n,t)};function zr(e){let t=e.getPropertyValue("content");return`${e.cssText} content: '${t.replace(/'|"/g,"")}';`}function Vr(e,t){return Ne(t).map(n=>{let r=e.getPropertyValue(n),s=e.getPropertyPriority(n);return`${n}: ${r}${s?" !important":""};`}).join(" ")}function Wr(e,t,n,r){let s=`.${e}:${t}`,c=n.cssText?zr(n):Vr(n,r);return document.createTextNode(`${s}{${c}}`)}function jt(e,t,n,r){let s=window.getComputedStyle(e,n),c=s.getPropertyValue("content");if(c===""||c==="none")return;let a=Yt();try{t.className=`${t.className} ${a}`}catch{return}let o=document.createElement("style");o.appendChild(Wr(a,n,s,r)),t.appendChild(o)}function zt(e,t,n){jt(e,t,":before",n),jt(e,t,":after",n)}var Vt="application/font-woff",Wt="image/jpeg",Qr={woff:Vt,woff2:Vt,ttf:"application/font-truetype",eot:"application/vnd.ms-fontobject",png:"image/png",jpg:Wt,jpeg:Wt,gif:"image/gif",tiff:"image/tiff",svg:"image/svg+xml",webp:"image/webp"};function Gr(e){let t=/\.([^./]*?)$/g.exec(e);return t?t[1]:""}function ne(e){let t=Gr(e).toLowerCase();return Qr[t]||""}function Kr(e){return e.split(/,/)[1]}function _e(e){return e.search(/^(data:)/)!==-1}function Ze(e,t){return`data:${t};base64,${e}`}async function Je(e,t,n){let r=await fetch(e,t);if(r.status===404)throw new Error(`Resource "${r.url}" not found`);let s=await r.blob();return new Promise((c,a)=>{let o=new FileReader;o.onerror=a,o.onloadend=()=>{try{c(n({res:r,result:o.result}))}catch(i){a(i)}},o.readAsDataURL(s)})}var Ke={};function Zr(e,t,n){let r=e.replace(/\?.*/,"");return n&&(r=e),/ttf|otf|eot|woff2?/i.test(r)&&(r=r.replace(/.*\//,"")),t?`[${t}]${r}`:r}async function oe(e,t,n){let r=Zr(e,t,n.includeQueryParams);if(Ke[r]!=null)return Ke[r];n.cacheBust&&(e+=(/\?/.test(e)?"&":"?")+new Date().getTime());let s;try{let c=await Je(e,n.fetchRequestInit,({res:a,result:o})=>(t||(t=a.headers.get("Content-Type")||""),Kr(o)));s=Ze(c,t)}catch(c){s=n.imagePlaceholder||"";let a=`Failed to fetch resource: ${e}`;c&&(a=typeof c=="string"?c:c.message),a&&console.warn(a)}return Ke[r]=s,s}async function Jr(e){let t=e.toDataURL();return t==="data:,"?e.cloneNode(!1):re(t)}async function en(e,t){if(e.currentSrc){let c=document.createElement("canvas"),a=c.getContext("2d");c.width=e.clientWidth,c.height=e.clientHeight,a?.drawImage(e,0,0,c.width,c.height);let o=c.toDataURL();return re(o)}let n=e.poster,r=ne(n),s=await oe(n,r,t);return re(s)}async function tn(e,t){var n;try{if(!((n=e?.contentDocument)===null||n===void 0)&&n.body)return await Ce(e.contentDocument.body,t,!0)}catch{}return e.cloneNode(!1)}async function rn(e,t){return P(e,HTMLCanvasElement)?Jr(e):P(e,HTMLVideoElement)?en(e,t):P(e,HTMLIFrameElement)?tn(e,t):e.cloneNode(Qt(e))}var nn=e=>e.tagName!=null&&e.tagName.toUpperCase()==="SLOT",Qt=e=>e.tagName!=null&&e.tagName.toUpperCase()==="SVG";async function on(e,t,n){var r,s;if(Qt(t))return t;let c=[];return nn(e)&&e.assignedNodes?c=z(e.assignedNodes()):P(e,HTMLIFrameElement)&&(!((r=e.contentDocument)===null||r===void 0)&&r.body)?c=z(e.contentDocument.body.childNodes):c=z(((s=e.shadowRoot)!==null&&s!==void 0?s:e).childNodes),c.length===0||P(e,HTMLVideoElement)||await c.reduce((a,o)=>a.then(()=>Ce(o,n)).then(i=>{i&&t.appendChild(i)}),Promise.resolve()),t}function sn(e,t,n){let r=t.style;if(!r)return;let s=window.getComputedStyle(e);s.cssText?(r.cssText=s.cssText,r.transformOrigin=s.transformOrigin):Ne(n).forEach(c=>{let a=s.getPropertyValue(c);c==="font-size"&&a.endsWith("px")&&(a=`${Math.floor(parseFloat(a.substring(0,a.length-2)))-.1}px`),P(e,HTMLIFrameElement)&&c==="display"&&a==="inline"&&(a="block"),c==="d"&&t.getAttribute("d")&&(a=`path(${t.getAttribute("d")})`),r.setProperty(c,a,s.getPropertyPriority(c))})}function an(e,t){P(e,HTMLTextAreaElement)&&(t.innerHTML=e.value),P(e,HTMLInputElement)&&t.setAttribute("value",e.value)}function cn(e,t){if(P(e,HTMLSelectElement)){let r=Array.from(t.children).find(s=>e.value===s.getAttribute("value"));r&&r.setAttribute("selected","")}}function ln(e,t,n){return P(t,Element)&&(sn(e,t,n),zt(e,t,n),an(e,t),cn(e,t)),t}async function fn(e,t){let n=e.querySelectorAll?e.querySelectorAll("use"):[];if(n.length===0)return e;let r={};for(let c=0;c<n.length;c++){let o=n[c].getAttribute("xlink:href");if(o){let i=e.querySelector(o),l=document.querySelector(o);!i&&l&&!r[o]&&(r[o]=await Ce(l,t,!0))}}let s=Object.values(r);if(s.length){let c="http://www.w3.org/1999/xhtml",a=document.createElementNS(c,"svg");a.setAttribute("xmlns",c),a.style.position="absolute",a.style.width="0",a.style.height="0",a.style.overflow="hidden",a.style.display="none";let o=document.createElementNS(c,"defs");a.appendChild(o);for(let i=0;i<s.length;i++)o.appendChild(s[i]);e.appendChild(a)}return e}async function Ce(e,t,n){return!n&&t.filter&&!t.filter(e)?null:Promise.resolve(e).then(r=>rn(r,t)).then(r=>on(e,r,t)).then(r=>ln(e,r,t)).then(r=>fn(r,t))}var Gt=/url\((['"]?)([^'"]+?)\1\)/g,un=/url\([^)]+\)\s*format\((["']?)([^"']+)\1\)/g,dn=/src:\s*(?:url\([^)]+\)\s*format\([^)]+\)[,;]\s*)+/g;function hn(e){let t=e.replace(/([.*+?^${}()|\[\]\/\\])/g,"\\$1");return new RegExp(`(url\\(['"]?)(${t})(['"]?\\))`,"g")}function mn(e){let t=[];return e.replace(Gt,(n,r,s)=>(t.push(s),n)),t.filter(n=>!_e(n))}async function pn(e,t,n,r,s){try{let c=n?Ut(t,n):t,a=ne(t),o;if(s){let i=await s(c);o=Ze(i,a)}else o=await oe(c,a,r);return e.replace(hn(t),`$1${o}$3`)}catch{}return e}function gn(e,{preferredFontFormat:t}){return t?e.replace(dn,n=>{for(;;){let[r,,s]=un.exec(n)||[];if(!s)return"";if(s===t)return`src: ${r};`}}):e}function et(e){return e.search(Gt)!==-1}async function Me(e,t,n){if(!et(e))return e;let r=gn(e,n);return mn(r).reduce((c,a)=>c.then(o=>pn(o,a,t,n)),Promise.resolve(r))}async function se(e,t,n){var r;let s=(r=t.style)===null||r===void 0?void 0:r.getPropertyValue(e);if(s){let c=await Me(s,null,n);return t.style.setProperty(e,c,t.style.getPropertyPriority(e)),!0}return!1}async function wn(e,t){await se("background",e,t)||await se("background-image",e,t),await se("mask",e,t)||await se("-webkit-mask",e,t)||await se("mask-image",e,t)||await se("-webkit-mask-image",e,t)}async function yn(e,t){let n=P(e,HTMLImageElement);if(!(n&&!_e(e.src))&&!(P(e,SVGImageElement)&&!_e(e.href.baseVal)))return;let r=n?e.src:e.href.baseVal,s=await oe(r,ne(r),t);await new Promise((c,a)=>{e.onload=c,e.onerror=t.onImageErrorHandler?(...i)=>{try{c(t.onImageErrorHandler(...i))}catch(l){a(l)}}:a;let o=e;o.decode&&(o.decode=c),o.loading==="lazy"&&(o.loading="eager"),n?(e.srcset="",e.src=s):e.href.baseVal=s})}async function _n(e,t){let r=z(e.childNodes).map(s=>tt(s,t));await Promise.all(r).then(()=>e)}async function tt(e,t){P(e,Element)&&(await wn(e,t),await yn(e,t),await _n(e,t))}function Kt(e,t){let{style:n}=e;t.backgroundColor&&(n.backgroundColor=t.backgroundColor),t.width&&(n.width=`${t.width}px`),t.height&&(n.height=`${t.height}px`);let r=t.style;return r!=null&&Object.keys(r).forEach(s=>{n[s]=r[s]}),e}var Zt={};async function Jt(e){let t=Zt[e];if(t!=null)return t;let r=await(await fetch(e)).text();return t={url:e,cssText:r},Zt[e]=t,t}async function er(e,t){let n=e.cssText,r=/url\(["']?([^"')]+)["']?\)/g,c=(n.match(/url\([^)]+\)/g)||[]).map(async a=>{let o=a.replace(r,"$1");return o.startsWith("https://")||(o=new URL(o,e.url).href),Je(o,t.fetchRequestInit,({result:i})=>(n=n.replace(a,`url(${i})`),[a,i]))});return Promise.all(c).then(()=>n)}function tr(e){if(e==null)return[];let t=[],n=/(\/\*[\s\S]*?\*\/)/gi,r=e.replace(n,""),s=new RegExp("((@.*?keyframes [\\s\\S]*?){([\\s\\S]*?}\\s*?)})","gi");for(;;){let i=s.exec(r);if(i===null)break;t.push(i[0])}r=r.replace(s,"");let c=/@import[\s\S]*?url\([^)]*\)[\s\S]*?;/gi,a="((\\s*?(?:\\/\\*[\\s\\S]*?\\*\\/)?\\s*?@media[\\s\\S]*?){([\\s\\S]*?)}\\s*?})|(([\\s\\S]*?){([\\s\\S]*?)})",o=new RegExp(a,"gi");for(;;){let i=c.exec(r);if(i===null){if(i=o.exec(r),i===null)break;c.lastIndex=o.lastIndex}else o.lastIndex=c.lastIndex;t.push(i[0])}return t}async function Cn(e,t){let n=[],r=[];return e.forEach(s=>{if("cssRules"in s)try{z(s.cssRules||[]).forEach((c,a)=>{if(c.type===CSSRule.IMPORT_RULE){let o=a+1,i=c.href,l=Jt(i).then(w=>er(w,t)).then(w=>tr(w).forEach(h=>{try{s.insertRule(h,h.startsWith("@import")?o+=1:s.cssRules.length)}catch(d){console.error("Error inserting rule from remote css",{rule:h,error:d})}})).catch(w=>{console.error("Error loading remote css",w.toString())});r.push(l)}})}catch(c){let a=e.find(o=>o.href==null)||document.styleSheets[0];s.href!=null&&r.push(Jt(s.href).then(o=>er(o,t)).then(o=>tr(o).forEach(i=>{a.insertRule(i,a.cssRules.length)})).catch(o=>{console.error("Error loading remote stylesheet",o)})),console.error("Error inlining remote css file",c)}}),Promise.all(r).then(()=>(e.forEach(s=>{if("cssRules"in s)try{z(s.cssRules||[]).forEach(c=>{n.push(c)})}catch(c){console.error(`Error while reading CSS rules from ${s.href}`,c)}}),n))}function bn(e){return e.filter(t=>t.type===CSSRule.FONT_FACE_RULE).filter(t=>et(t.style.getPropertyValue("src")))}async function En(e,t){if(e.ownerDocument==null)throw new Error("Provided element is not within a Document");let n=z(e.ownerDocument.styleSheets),r=await Cn(n,t);return bn(r)}function rr(e){return e.trim().replace(/["']/g,"")}function xn(e){let t=new Set;function n(r){(r.style.fontFamily||getComputedStyle(r).fontFamily).split(",").forEach(c=>{t.add(rr(c))}),Array.from(r.children).forEach(c=>{c instanceof HTMLElement&&n(c)})}return n(e),t}async function nr(e,t){let n=await En(e,t),r=xn(e);return(await Promise.all(n.filter(c=>r.has(rr(c.style.fontFamily))).map(c=>{let a=c.parentStyleSheet?c.parentStyleSheet.href:null;return Me(c.cssText,a,t)}))).join(`
`)}async function or(e,t){let n=t.fontEmbedCSS!=null?t.fontEmbedCSS:t.skipFonts?null:await nr(e,t);if(n){let r=document.createElement("style"),s=document.createTextNode(n);r.appendChild(s),e.firstChild?e.insertBefore(r,e.firstChild):e.appendChild(r)}}async function Rn(e,t={}){let{width:n,height:r}=Ge(e,t),s=await Ce(e,t,!0);return await or(s,t),await tt(s,t),Kt(s,t),await Xt(s,n,r)}async function sr(e,t={}){let{width:n,height:r}=Ge(e,t),s=await Rn(e,t),c=await re(s),a=document.createElement("canvas"),o=a.getContext("2d"),i=t.pixelRatio||Ht(),l=t.canvasWidth||n,w=t.canvasHeight||r;return a.width=l*i,a.height=w*i,t.skipAutoScale||qt(a),a.style.width=`${l}`,a.style.height=`${w}`,t.backgroundColor&&(o.fillStyle=t.backgroundColor,o.fillRect(0,0,a.width,a.height)),o.drawImage(c,0,0,a.width,a.height),a}var rt=640,nt=227,ar=new Map;function An(e){let t="";for(let r=0;r<e.length;r+=32768)t+=String.fromCharCode(...e.subarray(r,r+32768));return btoa(t)}async function Ie(e){try{let t=await fetch(e,{mode:"cors"});if(!t.ok)return null;let n=await t.arrayBuffer();return`data:font/woff2;base64,${An(new Uint8Array(n))}`}catch{return null}}function Tn(e="/assets/card-renderer"){let t=e.replace(/\/+$/,""),n=ar.get(t);if(n)return n;let r=(async()=>{let[s,c,a,o]=await Promise.all([Ie(`${t}/fonts/HapticPro-Regular.woff2`),Ie(`${t}/fonts/HapticPro-Extrabold.woff2`),Ie(`${t}/fonts/alteredicons.woff2`),Ie(`${t}/fonts/NotoSansSymbols-circled.woff2`)]);if(!s&&!c&&!a&&!o)return we(t);let i=[];return s&&i.push(`@font-face{font-family:'HapticPro';src:url('${s}') format('woff2');font-weight:400;font-style:normal;}`),c&&i.push(`@font-face{font-family:'HapticPro';src:url('${c}') format('woff2');font-weight:800;font-style:normal;}`),a&&i.push(`@font-face{font-family:'alteredicons';src:url('${a}') format('woff2');font-weight:normal;font-style:normal;}`),o&&i.push(`@font-face{font-family:'NotoSansSymbols-circled';src:url('${o}') format('woff2');font-weight:normal;font-style:normal;}`),i.join(`
`)})();return ar.set(t,r),r}function ot(e){return new Promise((t,n)=>{let r=new Image;r.crossOrigin="anonymous",r.onload=()=>t(r),r.onerror=()=>n(new Error(`Failed to load image: ${e}`)),r.src=e})}async function Ln(e,t,n){let r=t.illustrationSource;if(r){if(typeof r=="string")return{img:await ot(r),cleanup:()=>{}};let o=URL.createObjectURL(r);try{return{img:await ot(o),cleanup:()=>URL.revokeObjectURL(o)}}catch(i){throw URL.revokeObjectURL(o),i}}let s=V(t.locale??e.forge?.lang),c=Ae(de(e,s)),a=[...Re(e,c,{cdnUrl:t.cdnUrl,communityCdnUrl:t.communityCdnUrl,locale:s}),`${n}/img/ALT_OFFICIAL_CARDBACK.png`];for(let o of a)try{return{img:await ot(o),cleanup:()=>{}}}catch{}throw new Error(`No illustration could be loaded for ${e.reference}`)}function Bn(e,t,n=U,r=j){let s=document.createElement("canvas");s.width=n,s.height=r;let c=s.getContext("2d");if(!c)throw new Error("2D canvas context unavailable");let a=e.naturalWidth||e.width||n,o=e.naturalHeight||e.height||r,i=Math.max(n/a,r/o)*(t.zoom/100),l=a*i,w=o*i,h=t.x/100,d=t.y/100,b=(r-w)*d;if(c.fillStyle="#000000",c.fillRect(0,0,n,r),t.flipX){c.save(),c.translate(n,0),c.scale(-1,1);let k=(n-l)*(1-h);c.drawImage(e,k,b,l,w),c.restore()}else{let k=(n-l)*h;c.drawImage(e,k,b,l,w)}return s}function Sn(e){let t=document.createElement("canvas");t.width=rt,t.height=nt;let n=t.getContext("2d");if(!n)throw new Error("2D canvas context unavailable");let r=e.width,s=Math.round(r*nt/rt),c=Math.round(e.height*.21);return n.drawImage(e,0,c,r,s,0,0,rt,nt),t}function Pe(e,t,n){return new Promise((r,s)=>{e.toBlob(c=>{c?r(c):s(new Error(`Canvas export returned null for ${t}`))},t,n)})}function cr(){return new Promise(e=>{typeof requestAnimationFrame=="function"?requestAnimationFrame(()=>e()):setTimeout(e,0)})}async function ir(e,t={}){let n=(t.assetsBaseUrl??"/assets/card-renderer").replace(/\/+$/,""),r=V(t.locale??e.forge?.lang),s=Fe(t.bgTransform??e.artConfig??e.forge?.bgTransform),c=de(e,r),a=he[c].blackBleed,o=t.assetWebpQuality??.92,i=t.sdWebpQuality??.9,l=t.hdJpgQuality??.95;await vt(n);let w=await Tn(n),{img:h,cleanup:d}=await Ln(e,t,n),b,k;try{b=Bn(h,s,U,j),k=b.toDataURL("image/png")}finally{d()}let T=await Pe(b,"image/webp",o),F;if((e.cardType?.reference??"").trim().toUpperCase()==="HERO"){let X=Sn(b);F=await Pe(X,"image/webp",o)}let $=document.createElement("div");$.style.cssText=`position:fixed;left:-99999px;top:0;width:${U}px;height:${j}px;overflow:hidden;pointer-events:none;z-index:-1;`;let S=document.createElement("style");S.textContent=ye,$.appendChild(S);let q=Z(e,{...t,locale:r,assetsBaseUrl:n,illustrationSource:k,bgTransform:{zoom:100,x:50,y:50,flipX:!1},qrNonce:t.qrNonce??!1});q.element.style.width=`${U}px`,q.element.style.height=`${j}px`,$.appendChild(q.element),document.body.appendChild($);try{await q.ready,"fonts"in document&&document.fonts?.ready&&await document.fonts.ready,await cr(),await cr();let X=await sr(q.element,{width:U,height:j,pixelRatio:1,fontEmbedCSS:w,cacheBust:!1}),v=await Pe(X,"image/webp",i),D=document.createElement("canvas");D.width=U,D.height=j;let u=D.getContext("2d");if(!u)throw new Error("2D canvas context unavailable");u.fillStyle=a?"#000000":"#ffffff",u.fillRect(0,0,U,j),u.drawImage(X,0,0,U,j);let g=await Pe(D,"image/jpeg",l);return{sdWebp:v,hdJpg:g,assetWebp:T,...F?{heroWebp:F}:{}}}finally{q.cleanup(),$.remove()}}var Fn="https://cards.alteredcore.org",kn="/assets/card-renderer",$n=16,Oe=new Map,ve=new Map,st=new Map;function at(){if(typeof window>"u")return{};let e=window.AC_CDN_CONFIG,t=window.ALTERED_RENDER_CONFIG;return{...e?.cdnUrl?{cdnUrl:e.cdnUrl}:{},...e?.communityCdnUrl?{communityCdnUrl:e.communityCdnUrl}:{},...e?.cardsApiUrl?{cardsApiUrl:e.cardsApiUrl}:{},...t}}function ct(e,t){return(e&&e.trim()?e:t).replace(/\/+$/,"")}function lr(e){if(Array.isArray(e))return e;if(e&&typeof e=="object"){let t=e;if(Array.isArray(t.cards))return t.cards;if(Array.isArray(t.items))return t.items;if(Array.isArray(t["hydra:member"]))return t["hydra:member"];let n=Object.values(t).filter(r=>!!(r&&typeof r=="object"&&"reference"in r));if(n.length>0)return n}return[]}async function fr(e,t,n){let r=encodeURIComponent(t),s=[`${e}/api/cards/reference/${r}?locale=${n}`,`${e}/api/cards?reference=${r}&locale=${n}`];for(let c of s)try{let a=await fetch(c,{headers:{Accept:"application/json"}});if(!a.ok)continue;let o=await a.json();if(o&&typeof o=="object"&&"reference"in o)return o;let i=lr(o),l=i.find(w=>w.reference===t)??i[0];if(l)return l}catch{}return null}async function Nn(e,t,n){st.delete(e);let r=ve.get(e)??[];if(ve.delete(e),r.length===0)return;let s=[...new Set(r.map(o=>o.ref))],c=new Map;try{let o=await fetch(`${t}/api/cards/batch?locale=${n}`,{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({references:s})});if(o.ok){let i=await o.json();for(let l of lr(i))l?.reference&&c.set(l.reference,l)}}catch{}let a=s.filter(o=>!c.has(o));a.length>0&&await Promise.all(a.map(async o=>{c.set(o,await fr(t,o,n))}));for(let o of r)o.resolve(c.get(o.ref)??null)}function ur(e,t={}){let n=at(),r=ct(t.apiUrl??n.cardsApiUrl,Fn),s=V(t.locale??n.locale),c=`${r}|${s}|${e}`,a=Oe.get(c);if(a)return a;let l=((t.fetchMode??n.fetchMode??"batch")==="single"?fr(r,e,s):new Promise((w,h)=>{let d=`${r}|${s}`,b=ve.get(d)??[];b.push({ref:e,resolve:w,reject:h}),ve.set(d,b),st.has(d)||st.set(d,setTimeout(()=>void Nn(d,r,s),$n))})).catch(w=>{throw Oe.delete(c),w});return Oe.set(c,l),l}function Yo(){Oe.clear()}var Mn=`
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
`,it=class extends HTMLElement{static get observedAttributes(){return["ref","locale","collection","mode","api-url","cdn-url","community-cdn-url","assets-url","fetch-mode","eager"]}_card=null;_handle=null;_renderSeq=0;_shadow;constructor(){super(),this._shadow=this.attachShadow({mode:"open"})}get ref(){return this.getAttribute("ref")??""}set ref(t){this.setAttribute("ref",t)}get locale(){return V(this.getAttribute("locale")??at().locale)}set locale(t){this.setAttribute("locale",t)}get mode(){return(this.getAttribute("mode")??"").trim().toLowerCase()}set mode(t){this.setAttribute("mode",t)}get card(){return this._card}set card(t){this._card=t,this.isConnected&&this.render()}connectedCallback(){this.render()}disconnectedCallback(){this.disposeHandle()}attributeChangedCallback(){this.isConnected&&this.render()}disposeHandle(){this._handle&&(this._handle.cleanup(),this._handle=null)}ensureShadowStyles(t){if(ke(document,t),!this._shadow.querySelector("style[data-ac-wc]")){let n=document.createElement("style");n.setAttribute("data-ac-wc","true"),n.textContent=`${we(t)}
${ye}
${Mn}`,this._shadow.appendChild(n)}}clearShadowContent(){for(let t of[...this._shadow.childNodes])t instanceof HTMLStyleElement&&t.hasAttribute("data-ac-wc")||this._shadow.removeChild(t)}markReady(t=""){if(this.dataset.ready="true",!this.querySelector("canvas[data-ac-ready]")){let n=document.createElement("canvas");n.width=744,n.height=1039,n.hidden=!0,n.setAttribute("aria-hidden","true"),n.dataset.acReady="true",this.appendChild(n)}this.dispatchEvent(new CustomEvent("card-rendered",{detail:{reference:this.ref,frameType:t},bubbles:!0}))}renderQrCodeOnly(t,n,r,s){let c=document.createElement("div");c.className="ac-wc-prebuilt";let a=document.createElement("img");a.className="ac-wc-prebuilt-img",a.alt=O(t.name,n)||t.reference,a.crossOrigin="anonymous",this.hasAttribute("eager")&&a.setAttribute("fetchpriority","high");let o=(t.hasCommunityImages?He(t.reference,{locale:n,cdnUrl:r,communityCdnUrl:s,hasCommunityImages:!0,imageVersion:t.imageVersion}):O(t.imagePath,n))||He(t.reference,{locale:n,cdnUrl:r,communityCdnUrl:s,hasCommunityImages:t.hasCommunityImages,imageVersion:t.imageVersion}),i=ue(t),l=Be(t.reference,i,!1),{size:w,path:h}=Le(l),d=document.createElement("div");d.className="ac-card-qr",d.innerHTML=`<svg viewBox="0 0 ${w} ${w}" xmlns="http://www.w3.org/2000/svg"><path d="${h}" fill="#000000"/></svg>`;let b=()=>this.markReady("qrcode");a.addEventListener("load",b,{once:!0}),a.addEventListener("error",b,{once:!0}),a.src=o,c.appendChild(a),c.appendChild(d),this.clearShadowContent(),this._shadow.appendChild(c)}async render(){let t=++this._renderSeq,n=at(),r=ct(this.getAttribute("assets-url")??n.assetsBaseUrl,kn),s=ct(this.getAttribute("cdn-url")??n.cdnUrl,Ye),c=this.getAttribute("community-cdn-url")??n.communityCdnUrl,a=this.getAttribute("api-url")??n.cardsApiUrl,o=this.locale;this.ensureShadowStyles(r),delete this.dataset.ready,this.disposeHandle();let i=this._card,l=this.ref.trim();if(!i||l&&i.reference!==l){if(!l){this.clearShadowContent();return}this.clearShadowContent();let h=document.createElement("div");if(h.className="ac-wc-loading",this._shadow.appendChild(h),i=await ur(l,{apiUrl:a,locale:o,fetchMode:this.getAttribute("fetch-mode")??void 0}),t!==this._renderSeq||!this.isConnected)return;i||(i={reference:l})}if(this.mode==="qrcode"){this.renderQrCodeOnly(i,o,s,c);return}let w=Z(i,{locale:o,assetsBaseUrl:r,cdnUrl:s,communityCdnUrl:c,eager:this.hasAttribute("eager")});if(t!==this._renderSeq||!this.isConnected){w.cleanup();return}this._handle=w,this.clearShadowContent(),this._shadow.appendChild(w.element),await w.ready,!(t!==this._renderSeq||!this.isConnected)&&this.markReady(w.element.dataset.frameType??"")}};function dr(e="altered-card"){typeof customElements<"u"&&!customElements.get(e)&&customElements.define(e,it)}var In={version:"1.0.0",init(e={}){typeof window<"u"&&(window.ALTERED_RENDER_CONFIG={...window.ALTERED_RENDER_CONFIG,...e}),dr()},render(e,t={}){return Z(e,t)},mount(e,t,n={}){let r=Z(t,n);return e.replaceChildren(r.element),r},async mountFromApi(e,t,n={}){let r=await ur(t,{apiUrl:n.apiUrl,locale:n.locale})??{reference:t},s=Z(r,n);return e.replaceChildren(s.element),s},exportImages(e,t={}){return ir(e,t)}};typeof window<"u"&&(window.AlteredRender=In,dr());})();
