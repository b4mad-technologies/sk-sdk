export const sites = [
  {
    "id": "sdk",
    "label": "SDK",
    "url": "https://sdk.docs.spellkave.com/",
    "public": true
  },
  {
    "id": "content",
    "label": "Content",
    "url": "https://content.docs.spellkave.com/",
    "public": true
  },
  {
    "id": "sites",
    "label": "Sites",
    "url": "https://sites.docs.spellkave.com/",
    "public": true
  },
  {
    "id": "games",
    "label": "Games",
    "url": "https://games.docs.spellkave.com/",
    "public": true
  },
  {
    "id": "server",
    "label": "Server",
    "url": "https://server.docs.spellkave.com/",
    "public": false
  },
  {
    "id": "npc-host",
    "label": "NPC host",
    "url": "https://npc-host.docs.spellkave.com/",
    "public": false
  },
  {
    "id": "operations",
    "label": "Operations",
    "url": "https://operations.docs.spellkave.com/",
    "public": false
  },
  {
    "id": "meta",
    "label": "Meta",
    "url": "https://meta.docs.spellkave.com/",
    "public": false
  }
];

export function visibleSites(isPublic, inventory = sites) {
  return inventory.filter((site) => !isPublic || site.public);
}
