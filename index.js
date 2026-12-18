
const express=require("express");
const {Client,GatewayIntentBits,Partials,ChannelType,StringSelectMenuBuilder,PermissionFlagsBits,EmbedBuilder,AttachmentBuilder,ActionRowBuilder,ButtonBuilder,ButtonStyle,SlashCommandBuilder,REST,Routes}=require("discord.js");
const QRCode=require("qrcode"), sharp=require("sharp"), axios=require("axios"), jsQR=require("jsqr"), {MongoClient}=require("mongodb"), path=require("path"), fs=require("fs");
const app=express(); app.get("/",(_req,res)=>res.send("<h1>QR Code Bot is Online!</h1>")); app.listen(process.env.PORT||2000,()=>console.log("Web server is running."));
const TOKEN=process.env.token, CLIENT_ID=process.env.client_id||"1564977838451458088", GUILD_ID=process.env.guild_id||"", MONGO_URI=process.env.mongodb, DATABASE_NAME="QRBot";
const BLOCKED_DOMAINS=["pornhub.com","xvideos.com","xnxx.com","xhamster.com","redtube.com","youporn.com","tube8.com","spankbang.com","chaturbate.com","onlyfans.com","rule34.xxx","eporner.com","nhentai.net","hentaihaven.xxx","sex.com","xhamster.desi","porn.com","beeg.com","tnaflix.com","motherless.com","fapello.com"];
const TEMPLATE_DATA=[
["1","القالب 1",264,292,61,41,166,166],["2","القالب 2",330,371,73,130,167,167],["3","القالب 3",295,306,71,22,171,168],["4","القالب 4",296,305,73,44,167,167],
["5","القالب 5",265,316,59,25,141,140],["6","القالب 6",236,275,63,29,139,138],["7","القالب 7",268,326,71,30,139,139],["8","القالب 8",293,309,53,51,166,166],
["9","القالب 9",252,289,50,73,149,149],["10","القالب 10",242,245,61,44,129,129],["11","القالب 11",246,320,62,149,141,142],["12","القالب 12",234,280,42,82,114,113],
["13","القالب 13",265,190,36,20,81,81],["14","القالب 14",302,432,63,177,166,166],["15","القالب 15",223,282,31,29,171,172],["16","قالب الهدية",605,604,185,208,224,223]
].map(([id,label,width,height,x,y,boxWidth,boxHeight])=>({id,label,width,height,x,y,boxWidth,boxHeight,file:path.join(__dirname,"templates",`${id}.png`)}));
const SESSION_TTL_MS=24*60*60*1000;
const MAIN_COLORS=[
{label:"وردي",value:"#E68AD9",emoji:"🌸"},{label:"بنفسجي",value:"#9B59B6",emoji:"💜"},
{label:"أزرق",value:"#3498DB",emoji:"💙"},{label:"سماوي",value:"#45C4D6",emoji:"🩵"},
{label:"أخضر",value:"#2ECC71",emoji:"💚"},{label:"أصفر",value:"#F1C40F",emoji:"💛"},
{label:"برتقالي",value:"#E67E22",emoji:"🧡"},{label:"أحمر",value:"#E74C3C",emoji:"❤️"},
{label:"أسود",value:"#202020",emoji:"⚫"},{label:"أبيض",value:"#FFFFFF",emoji:"⚪"}];
const FRAME_COLORS=[
{label:"أسود",value:"#202020",emoji:"⚫"},{label:"أبيض",value:"#FFFFFF",emoji:"⚪"},
{label:"وردي",value:"#E68AD9",emoji:"🌸"},{label:"بنفسجي",value:"#9B59B6",emoji:"💜"},
{label:"أزرق",value:"#3498DB",emoji:"💙"},{label:"سماوي",value:"#45C4D6",emoji:"🩵"},
{label:"أخضر",value:"#2ECC71",emoji:"💚"},{label:"أصفر",value:"#F1C40F",emoji:"💛"},
{label:"برتقالي",value:"#E67E22",emoji:"🧡"},{label:"أحمر",value:"#E74C3C",emoji:"❤️"}];
const client=new Client({intents:[GatewayIntentBits.Guilds,GatewayIntentBits.GuildMessages,GatewayIntentBits.DirectMessages,GatewayIntentBits.MessageContent],partials:[Partials.Channel]});
const mongoClient=new MongoClient(MONGO_URI||"");
// نستخدم Collection الموجودة أصلًا من النظام السابق لتجنب إنشاء Collections جديدة.
// نخزن إعدادات كل سيرفر وتحذيراته وجلسات QR في مستند واحد لكل سيرفر.
let dataCollection;
async function connectMongo(){
  await mongoClient.connect();
  const db=mongoClient.db(DATABASE_NAME);
  dataCollection=db.collection("guild_settings");
  console.log("MongoDB connected (single existing collection mode).");
}
async function getSession(messageId){
  const key=`sessions.${messageId}`;
  const doc=await dataCollection.findOne({[key]:{$exists:true}});
  if(!doc)return null;
  const session=doc.sessions?.[messageId];
  if(!session)return null;
  if(session.expiresAt && new Date(session.expiresAt).getTime()<Date.now()){
    await dataCollection.updateOne({guildId:doc.guildId},{$unset:{[key]:""}});
    return null;
  }
  return session;
}
async function saveSession(session){
  const key=`sessions.${session.messageId}`;
  // تنظيف الجلسات المنتهية قبل إضافة جلسة جديدة لتقليل حجم المستند.
  const doc=await dataCollection.findOne({guildId:session.guildId},{projection:{sessions:1}});
  const unset={};
  for(const [id,item] of Object.entries(doc?.sessions||{})){
    if(item.expiresAt && new Date(item.expiresAt).getTime()<Date.now())unset[`sessions.${id}`]="";
  }
  const update={$set:{[key]:session}};
  if(Object.keys(unset).length)update.$unset=unset;
  await dataCollection.updateOne({guildId:session.guildId},update,{upsert:true});
}
async function updateSession(messageId,fields){
  const session=await getSession(messageId);
  if(!session)return null;
  const set={};
  for(const [key,value] of Object.entries(fields))set[`sessions.${messageId}.${key}`]=value;
  await dataCollection.updateOne({guildId:session.guildId},{$set:set});
  return {...session,...fields};
}
async function incrementWarning(guildId,userId){
  const field=`warnings.${userId}.count`;
  const result=await dataCollection.findOneAndUpdate(
    {guildId},
    {$inc:{[field]:1},$set:{[`warnings.${userId}.updatedAt`]:new Date()}},
    {upsert:true,returnDocument:"after"}
  );
  return {count:result?.warnings?.[userId]?.count??1};
}
const commands=[new SlashCommandBuilder().setName("set").setDescription("تحديد رومات تحويل الروابط إلى QR Code")
.addChannelOption(o=>o.setName("channel_id").setDescription("الروم الأول - إجباري").addChannelTypes(ChannelType.GuildText).setRequired(true))
.addChannelOption(o=>o.setName("channel_id2").setDescription("الروم الثاني - اختياري").addChannelTypes(ChannelType.GuildText))
.addChannelOption(o=>o.setName("channel_id3").setDescription("الروم الثالث - اختياري").addChannelTypes(ChannelType.GuildText))
.addChannelOption(o=>o.setName("channel_id4").setDescription("الروم الرابع - اختياري").addChannelTypes(ChannelType.GuildText))
.addChannelOption(o=>o.setName("channel_id5").setDescription("الروم الخامس - اختياري").addChannelTypes(ChannelType.GuildText)).toJSON()];
async function registerCommands(){const rest=new REST({version:"10"}).setToken(TOKEN);const route=GUILD_ID?Routes.applicationGuildCommands(CLIENT_ID,GUILD_ID):Routes.applicationCommands(CLIENT_ID);await rest.put(route,{body:commands});console.log("Slash commands registered.");}
function extractURL(content){const match=content.match(/https?:\/\/[^\s<>]+/i);if(!match)return null;const url=match[0].replace(/[.,!?;:]+$/,"");try{const parsed=new URL(url);if(!["http:","https:"].includes(parsed.protocol))return null;return{url,hostname:parsed.hostname.toLowerCase().replace(/^www\./,"")};}catch{return null;}}
function isBlockedDomain(hostname){return BLOCKED_DOMAINS.some(domain=>hostname===domain||hostname.endsWith("."+domain));}
async function readQRCode(imageUrl){try{const response=await axios.get(imageUrl,{responseType:"arraybuffer",timeout:20000,maxContentLength:15*1024*1024});const {data,info}=await sharp(Buffer.from(response.data),{animated:false}).rotate().ensureAlpha().raw().toBuffer({resolveWithObject:true});const result=jsQR(new Uint8ClampedArray(data),info.width,info.height,{inversionAttempts:"attemptBoth"});return result?result.data:null;}catch(error){console.error("QR Reading Error:",error);return null;}}
function validHex(v){return /^#?[0-9a-fA-F]{6}$/.test(v||"");} function normalizeHex(v){return v.startsWith("#")?v.toUpperCase():`#${v.toUpperCase()}`;}
function hexToRgb(h){const v=normalizeHex(h).slice(1);return[parseInt(v.slice(0,2),16),parseInt(v.slice(2,4),16),parseInt(v.slice(4,6),16)];}
function rgbToHsl(r,g,b){r/=255;g/=255;b/=255;const max=Math.max(r,g,b),min=Math.min(r,g,b);let h=0,s=0;const l=(max+min)/2;if(max!==min){const d=max-min;s=l>.5?d/(2-max-min):d/(max+min);if(max===r)h=(g-b)/d+(g<b?6:0);else if(max===g)h=(b-r)/d+2;else h=(r-g)/d+4;h/=6;}return[h,s,l];}
function hslToRgb(h,s,l){if(s===0)return[l*255,l*255,l*255];const hue=(p,q,t)=>{if(t<0)t+=1;if(t>1)t-=1;if(t<1/6)return p+(q-p)*6*t;if(t<1/2)return q;if(t<2/3)return p+(q-p)*(2/3-t)*6;return p;};const q=l<.5?l*(1+s):l+s-l*s,p=2*l-q;return[hue(p,q,h+1/3)*255,hue(p,q,h)*255,hue(p,q,h-1/3)*255];}
async function recolorTemplate(template,colorHex){const {data,info}=await sharp(template.file).ensureAlpha().raw().toBuffer({resolveWithObject:true});const [tr,tg,tb]=hexToRgb(colorHex);const [targetHue]=rgbToHsl(tr,tg,tb);for(let i=0;i<data.length;i+=4){if(data[i+3]===0)continue;const [h,s,l]=rgbToHsl(data[i],data[i+1],data[i+2]);if(l>.965)continue;const newS=l<.08?.48:Math.max(.52,s);const [r,g,b]=hslToRgb(targetHue,newS,l);data[i]=Math.round(r);data[i+1]=Math.round(g);data[i+2]=Math.round(b);}return sharp(data,{raw:info}).png().toBuffer();}
async function renderTemplate(url,templateId,colorHex,frameHex){
  const t=TEMPLATE_DATA.find(x=>x.id===templateId);
  if(!t||!fs.existsSync(t.file))throw Error(`Template ${templateId} missing`);
  const base=await recolorTemplate(t,colorHex);
  const box=Math.min(t.boxWidth,t.boxHeight);
  const qrSize=Math.max(64,box-Math.max(10,Math.round(box*.10)));
  const qr=await QRCode.toBuffer(url,{type:"png",width:qrSize,margin:1,errorCorrectionLevel:"H",color:{dark:"#111111",light:"#FFFFFF"}});
  const left=Math.round(t.x+(t.boxWidth-qrSize)/2),top=Math.round(t.y+(t.boxHeight-qrSize)/2);
  const frameWidth=Math.max(3,Math.round(box*.035));
  const frameSvg=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${t.width}" height="${t.height}"><rect x="${t.x+frameWidth/2}" y="${t.y+frameWidth/2}" width="${Math.max(1,t.boxWidth-frameWidth)}" height="${Math.max(1,t.boxHeight-frameWidth)}" fill="none" stroke="${frameHex}" stroke-width="${frameWidth}"/></svg>`);
  return sharp(base).composite([{input:frameSvg,left:0,top:0},{input:qr,left,top}]).png().toBuffer();
}
function buildComponents(messageId,selected){
  const rows=[];
  for(let i=0;i<TEMPLATE_DATA.length;i+=4){
    const buttons=TEMPLATE_DATA.slice(i,i+4).map(t=>new ButtonBuilder()
      .setCustomId(`template:${messageId}:${t.id}`).setLabel(t.label)
      .setStyle(t.id===selected?ButtonStyle.Success:ButtonStyle.Secondary));
    if(i+4>=TEMPLATE_DATA.length)buttons.push(new ButtonBuilder()
      .setCustomId(`download:${messageId}`).setLabel("تنزيل").setEmoji("📥").setStyle(ButtonStyle.Success));
    rows.push(new ActionRowBuilder().addComponents(...buttons));
  }
  const options=[
    ...MAIN_COLORS.map(c=>({label:`لون القالب: ${c.label}`,value:`main:${c.value}`,description:c.value,emoji:c.emoji})),
    ...FRAME_COLORS.map(c=>({label:`لون الإطار: ${c.label}`,value:`frame:${c.value}`,description:c.value,emoji:c.emoji}))
  ];
  rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
    .setCustomId(`palette:${messageId}`).setPlaceholder("🎨 اختر لون القالب أو الإطار").addOptions(options)));
  return rows;
}
function previewEmbed(t,color,frame){return new EmbedBuilder().setColor(color).setTitle("🖼️ معاينة قالب QR").setDescription(`**التصميم:** ${t.label}\n**لون القالب:** ${color}\n**لون الإطار:** ${frame}\n\nاختر اللون من القائمة لتحديث المعاينة مباشرة.`).setImage("attachment://qr-template.png").setFooter({text:"QR Code Template Studio"});}
client.once("ready",()=>console.log(`Bot online: ${client.user.tag}`));
async function sendBlockedNotice(message){try{await message.author.send(`🚫 تم حذف الرابط الذي أرسلته في سيرفر **${message.guild.name}**.\n\nهذا البوت لا يسمح بتحويل الروابط من المواقع المحظورة.`);}catch{console.log("تعذر إرسال تنبيه حظر الرابط.");}}
client.on("interactionCreate",async interaction=>{try{
if(interaction.isChatInputCommand()&&interaction.commandName==="set"){if(!interaction.guild)return interaction.reply({content:"❌ هذا الأمر يعمل داخل السيرفر فقط.",ephemeral:true});if(!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild))return interaction.reply({content:"❌ تحتاج صلاحية إدارة السيرفر.",ephemeral:true});await interaction.deferReply({ephemeral:true});const names=["channel_id","channel_id2","channel_id3","channel_id4","channel_id5"],channels=names.map(n=>interaction.options.getChannel(n)).filter(Boolean);if(channels.some(ch=>!ch.isTextBased()||ch.guildId!==interaction.guildId))return interaction.editReply("❌ اختر رومات نصية من نفس السيرفر.");const channelIds=[...new Set(channels.map(ch=>ch.id))];await dataCollection.updateOne({guildId:interaction.guildId},{$set:{channelIds,updatedBy:interaction.user.id,updatedAt:new Date()}},{upsert:true});const embed=new EmbedBuilder().setColor("#2ECC71").setTitle("✅ تم تعيين الرومات").setDescription(channelIds.map((id,i)=>`${i+1}. <#${id}>`).join("\n")).setFooter({text:`عدد الرومات: ${channelIds.length}/5`});return interaction.editReply({embeds:[embed]});}
if(interaction.isButton()&&interaction.customId.startsWith("template:")){const [,messageId,templateId]=interaction.customId.split(":"),session=await getSession(messageId);if(!session)return interaction.reply({content:"انتهت صلاحية هذه المعاينة. أرسل الرابط مرة أخرى.",ephemeral:true});if(session.userId!==interaction.user.id)return interaction.reply({content:"❌ هذه أزرار صاحب الرابط فقط.",ephemeral:true});const t=TEMPLATE_DATA.find(x=>x.id===templateId);if(!t)return interaction.reply({content:"القالب غير موجود.",ephemeral:true});await interaction.deferUpdate();const color=session.colorHex||"#E68AD9",frame=session.frameHex||"#202020",image=await renderTemplate(session.url,templateId,color,frame);await updateSession(messageId,{templateId,updatedAt:new Date()});await interaction.message.edit({embeds:[previewEmbed(t,color,frame)],files:[new AttachmentBuilder(image,{name:"qr-template.png"})],attachments:[],components:buildComponents(messageId,templateId)});return;}
if(interaction.isStringSelectMenu()&&interaction.customId.startsWith("palette:")){
  const messageId=interaction.customId.split(":")[1],session=await getSession(messageId);
  if(!session)return interaction.reply({content:"انتهت صلاحية هذه المعاينة.",ephemeral:true});
  if(session.userId!==interaction.user.id)return interaction.reply({content:"❌ هذه المعاينة تخص صاحب الرابط فقط.",ephemeral:true});
  if(!session.templateId)return interaction.reply({content:"اختر قالبًا أولًا، ثم اختر اللون الذي تريده.",ephemeral:true});
  const [kind,value]=interaction.values[0].split(":");
  if(!["main","frame"].includes(kind)||!validHex(value))return interaction.reply({content:"اختيار اللون غير صالح.",ephemeral:true});
  const color=kind==="main"?normalizeHex(value):(session.colorHex||"#E68AD9");
  const frame=kind==="frame"?normalizeHex(value):(session.frameHex||"#202020");
  await interaction.deferUpdate();
  const t=TEMPLATE_DATA.find(x=>x.id===session.templateId),image=await renderTemplate(session.url,session.templateId,color,frame);
  await updateSession(messageId,{...(kind==="main"?{colorHex:color}:{frameHex:frame}),updatedAt:new Date()});
  await interaction.message.edit({embeds:[previewEmbed(t,color,frame)],files:[new AttachmentBuilder(image,{name:"qr-template.png"})],attachments:[],components:buildComponents(messageId,session.templateId)});
  return;
}
if(interaction.isButton()&&interaction.customId.startsWith("download:")){const messageId=interaction.customId.split(":")[1],session=await getSession(messageId);if(!session)return interaction.reply({content:"انتهت صلاحية هذه المعاينة.",ephemeral:true});if(session.userId!==interaction.user.id)return interaction.reply({content:"❌ هذه المعاينة تخص الشخص الذي أرسل الرابط.",ephemeral:true});if(!session.templateId)return interaction.reply({content:"اختر قالبًا أولًا قبل التنزيل.",ephemeral:true});await interaction.deferReply({ephemeral:true});const image=await renderTemplate(session.url,session.templateId,session.colorHex||"#E68AD9",session.frameHex||"#202020");return interaction.editReply({content:"📥 هذه صورتك النهائية:",files:[new AttachmentBuilder(image,{name:`QR-${session.templateId}.png`})]});}
}catch(error){console.error("Interaction error:",error);if(interaction.isRepliable()&&!interaction.replied&&!interaction.deferred)interaction.reply({content:"❌ حدث خطأ أثناء تنفيذ الطلب.",ephemeral:true}).catch(()=>null);}});
client.on("messageCreate",async message=>{if(!message.guild||message.author.bot)return;try{const settings=await dataCollection.findOne({guildId:message.guild.id});if(!settings||!settings.channelIds?.includes(message.channel.id))return;
if(message.attachments.size){const images=[...message.attachments.values()].filter(a=>a.contentType?.startsWith("image/")||/\.(png|jpe?g|webp|bmp)$/i.test(a.name||""));if(images.length){for(const a of images){const content=await readQRCode(a.url);if(!content){await message.reply({content:"❌ لم أتمكن من قراءة QR Code من الصورة.",allowedMentions:{repliedUser:false}}).catch(()=>null);return;}const decoded=extractURL(content);if(decoded&&isBlockedDomain(decoded.hostname)){await message.delete().catch(()=>null);await sendBlockedNotice(message);return;}const embed=new EmbedBuilder().setColor("#2ECC71").setTitle("📱 تم استخراج محتوى QR Code").setDescription(content.length>4000?content.slice(0,4000)+"\n...":content).addFields({name:"المرسل",value:message.member?.displayName||message.author.username}).setFooter({text:"QR Code Reader"}).setTimestamp();await message.reply({embeds:[embed],allowedMentions:{repliedUser:false}});return;}return;}}
if(message.content.trim().startsWith("+"))return;const result=extractURL(message.content);
if(!result){await message.delete().catch(()=>null);const warning=await incrementWarning(message.guild.id,message.author.id);if((warning?.count??1)>=2){try{await message.author.send(`⚠️ تم حذف رسالتك في سيرفر **${message.guild.name}**.\n\nهذا الروم مخصص لإرسال الروابط فقط لتحويلها إلى QR Code.\nيرجى عدم إرسال رسائل أخرى بدون رابط.`);}catch{console.log("تعذر إرسال التنبيه الخاص.");}}return;}
if(isBlockedDomain(result.hostname)){await message.delete().catch(()=>null);await sendBlockedNotice(message);return;}
const qr=await QRCode.toBuffer(result.url,{width:800,margin:2,errorCorrectionLevel:"H",color:{dark:"#000000",light:"#FFFFFF"}}),displayName=message.member?.displayName||message.author.username;
const embed=new EmbedBuilder().setColor("#2ECC71").setTitle(`📱 QR Code - ${displayName}`.slice(0,256)).setDescription("اختر قالبًا لمعاينة رمز QR داخله، ثم غيّر لون القالب كما تريد.").setImage("attachment://qrcode.png").setFooter({text:"QR Code Generator"});
const sent=await message.reply({embeds:[embed],files:[new AttachmentBuilder(qr,{name:"qrcode.png"})],allowedMentions:{repliedUser:false}});
await saveSession({messageId:sent.id,guildId:message.guild.id,channelId:message.channel.id,userId:message.author.id,url:result.url,templateId:null,colorHex:"#E68AD9",frameHex:"#202020",createdAt:new Date(),expiresAt:new Date(Date.now()+SESSION_TTL_MS)});
await sent.edit({components:buildComponents(sent.id,null)});await message.delete().catch(e=>console.error("Original message delete error:",e.message));
}catch(error){console.error("QR system error:",error);}});
(async()=>{try{if(!TOKEN||!MONGO_URI)throw Error("تأكد من ضبط متغيرات البيئة token و mongodb.");await connectMongo();await registerCommands();await client.login(TOKEN);}catch(error){console.error("Failed to start bot:",error);process.exit(1);}})();
