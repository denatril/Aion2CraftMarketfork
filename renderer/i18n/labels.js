'use strict';

let METHOD_TYPES,SOURCE_TYPES,WHERE_TR,WHERE_LONG,SOURCE_LABELS_TR;
function refreshLabels(){
METHOD_TYPES = {
  craft: 'Craft',
  convert: uiText("Dönüşüm"),
  npc: uiText("NPC'den satın al"),
  other: uiText("Diğer")
};
SOURCE_TYPES = {
  drop: 'Drop', npc: 'NPC', gather: uiText("Toplama"), quest: uiText("Görev"), chest: uiText("Sandık"), craft: 'Craft', other: uiText("Diğer")
};

// Market taxes are fixed in the game: server market 10%, World Market 20%.

WHERE_TR = { server: 'Server', world: 'World', npc: 'NPC', gather: uiText("Toplama") };
WHERE_LONG = { server: 'Server market', world: 'World Market', npc: 'NPC', gather: uiText("Topla (bedava)") };
SOURCE_LABELS_TR = { 'Crafting': 'Craft', 'Gathering': uiText("Toplama"), 'Merchant NPC': uiText("NPC tüccar"), 'Monster Drop': 'Drop', 'Drop': 'Drop', 'Quest': uiText("Görev"), 'Quest Reward': uiText("Görev ödülü"), 'Chest': uiText("Sandık"), 'Reward Chest': uiText("Sandık"), 'Conversion': uiText("Dönüşüm"), 'Looted from monsters': uiText("Canavar drop"), 'Trade Shop': uiText("Takas dükkanı"), 'Substance Morph': uiText("Dönüşüm"), 'Sanctuary': uiText("Sığınak"), 'Expedition': uiText("Sefer"), 'Field event': uiText("Alan etkinliği"), 'Achievements': uiText("Başarım"), 'Hidden Cube': uiText("Gizli küp"), 'Daeva Pass': 'Daeva Pass', 'Growth Support': uiText("Gelişim desteği") };
}
refreshLabels();
const srcLabel = (s) => (s.label && (SOURCE_LABELS_TR[s.label] || s.label)) || SOURCE_TYPES[s.type] || s.type;
