// plugins/jeu.js — .jeu (course 3D), .jeu dino, .jeu snake, .jeu morpion
export default {
    name: 'jeu',
    commands: ['jeu'],
    category: 'media',
    async handler(client, message, args) {
        await client.sendMiniApp(message.key.remoteJid, { game: args[0] || 'run', title: '⚉ AKANE GAME' })
    }
}
