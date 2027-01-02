import type { Release } from './releases.js';

/**
 * Les nouveautés présentées au joueur (docs/SPEC-NOUVEAUTES-ORACLE.md).
 *
 * Une entrée par version `alpha-*`, la plus récente EN PREMIER : l'ordre de
 * ce tableau fait foi pour « plus récent que ». Au tag d'une alpha, ajouter
 * en tête une entrée dont l'`id` est exactement le nom du tag, avec 2 à 5
 * points (titre court, une phrase) dans la voix de l'Oracle : malicieuse,
 * brève, jamais technique. Ne jamais retirer ni renommer une entrée déjà
 * déployée : les comptes l'ont peut-être vue.
 */
export const RELEASE_NOTES: readonly Release[] = [
  {
    id: 'alpha-2027.01.02.1',
    date: '2027-01-02',
    items: [
      {
        title: 'Vos routes s’habillent',
        text: 'Haies, bacs à fleurs, buissons et bancs se posent au bord de vos routes. Les haies voisines se soudent toutes seules. Je n’y suis pour rien : elles s’entendent bien.',
      },
      {
        title: 'Rien n’est vissé',
        text: 'Un clic droit soulève un accessoire, R le tourne, Suppr le retire. Le déplacer ne coûte rien. Le retirer ne rend rien non plus : j’ai vérifié deux fois.',
      },
      {
        title: 'Qui a éteint ?',
        text: 'Vos routes ne s’éclairent plus toutes seules : les braseros se posent à la main, où vous voulez. Vos anciens accessoires de carrefour ont glissé jusqu’à la place libre la plus proche. Avec tact, je vous assure.',
      },
      {
        title: 'Un banc à la bonne taille',
        text: 'Il a rétréci pour aller à vos habitants, et se tourne face à la route ou dos à elle. Comptez une pierre taillée et deux bois d’œuvre. Le repos a un prix, on me l’a répété.',
      },
    ],
  },
  {
    id: 'alpha-2027.01.01.1',
    date: '2027-01-01',
    items: [
      {
        title: 'La forêt a de la mémoire',
        text: 'Une souche redevient un arbre en vingt-huit jours, au même endroit. J’ai proposé d’aller plus vite. Les arbres ont refusé, à l’unanimité.',
      },
      {
        title: 'Un tronc n’attend pas',
        text: 'Laissez-le au sol trois jours, et il pourrit avec tout son bois. Je ne dirai pas qui en a oublié. J’ai simplement la liste.',
      },
      {
        title: 'Vous l’avez oublié ?',
        text: 'Un mot de passe perdu se remplace depuis l’entrée du jeu : un lien arrive par e-mail. Ne me demandez pas l’ancien, on ne me l’a jamais confié. J’essaie de ne pas mal le prendre.',
      },
    ],
  },
  {
    id: 'alpha-2026.12.31.1',
    date: '2026-12-31',
    items: [
      {
        title: 'Un toit bleu pour tout le monde',
        text: 'Votre hôtel de ville devient une maison commune, avec un porche et des bancs. Vous ne pourrez plus dire que vous ne l’aviez pas vue.',
      },
      {
        title: 'Laissez-le finir sa nuit',
        text: 'Aucun cartographe debout ? Donnez votre ordre quand même : le premier réveillé partira. Je me charge de le secouer. Doucement.',
      },
      {
        title: 'Un sac plus vite fait',
        text: 'Choisissez l’offrande, ou rien, et le sac est prêt, carottes comprises. Puis touchez « Explorer la zone ». La fumée, elle, n’attendra pas.',
      },
      {
        title: 'Le monde se pousse du bout du doigt',
        text: 'En prenant de la hauteur, vous trouverez une flèche sur chaque bord : la carte défile. Enfin, il me semble.',
      },
    ],
  },
  {
    id: 'alpha-2026.12.30.1',
    date: '2026-12-30',
    items: [
      {
        title: 'Il y a de la fumée au loin',
        text: 'Quelqu’un vit par là-bas. Un cartographe peut suivre la fumée, si votre université lui a appris les grands voyages. Je connais l’adresse, mais je ne dénonce personne.',
      },
      {
        title: 'On frappe à votre porte',
        text: 'Des voyageurs viendront planter leur tente près de chez vous, deux jours au plus. Offrez un repas, un lit ou un simple au revoir. Ceux qui mangent parlent.',
      },
      {
        title: 'Préparez son sac',
        text: 'Votre cartographe peut emporter une offrande pour ses hôtes et des carottes pour la route. Quand il est fatigué, il dort. J’ai essayé de l’en dissuader.',
      },
      {
        title: 'Une boussole sans nord',
        text: 'En prenant de la hauteur, vous verrez une aiguille. Elle ne montre pas le nord : il n’y en a pas. J’avais pourtant promis d’en commander un.',
      },
    ],
  },
  {
    id: 'alpha-2026.12.27.1',
    date: '2026-12-27',
    items: [
      {
        title: 'Votre village vous fait moins attendre',
        text: 'Il s’ouvre plus vite, et ses routes sont déjà tracées quand le rideau se lève. Je soignais mes entrées ; on m’a demandé d’abréger.',
      },
      {
        title: 'Une barre qui dit la vérité',
        text: 'Finis les trois petits points : une barre bleue avance avec le travail accompli. Et elle ne s’endort pas à 99 %, elle.',
      },
    ],
  },
  {
    id: 'alpha-2026.12.26.1',
    date: '2026-12-26',
    items: [
      {
        title: 'Vos bâtisseurs se montrent enfin',
        text: 'Maisons, scierie, tailleur de pierre, université, marché : tout se monte sous vos yeux, pièce par pièce, avec son équipe. L’un d’eux signe son travail à la peinture. Je mène l’enquête.',
      },
      {
        title: 'La scierie prend le vent',
        text: 'Une fosse, puis une halle, puis un moulin dont les ailes suivent la force du vent. Avant que vous ne demandiez : oui, le vent, c’est moi.',
      },
      {
        title: 'Envoyez un cartographe',
        text: 'Une ressource mystérieuse au loin ? Touchez-la et envoyez un cartographe, si votre université sait en former. Quand il s’arrête en chemin, il l’avoue.',
      },
      {
        title: 'Chacun part de chez soi',
        text: 'Pour les récoltes, vos habitants quittent leur maison et non plus tous l’hôtel de ville. L’embouteillage du matin ne manque à personne.',
      },
      {
        title: 'Des convois qui coupent au plus court',
        text: 'Vers les autres villages, on marche désormais en diagonale. Et s’il n’existe aucun chemin, je vous le dis, au lieu de vous faire réessayer jusqu’au soir.',
      },
    ],
  },
  {
    id: 'alpha-2026.11.05.1',
    date: '2026-11-05',
    items: [
      {
        title: 'Des routes qui épousent le relief',
        text: 'Terre, gravats et pavés suivent maintenant vos collines, trottoirs compris. Vos chemins rejoignent aussi les routes du village sans laisser de trou.',
      },
      {
        title: 'Chacun chez soi',
        text: 'Quand un voisin terrasse ou construit, votre village ne l’attend plus. Et si je suis vraiment débordé, je vous le dis au lieu de bouder.',
      },
    ],
  },
  {
    id: 'alpha-2026.11.04.1',
    date: '2026-11-04',
    items: [
      {
        title: 'Le terrain se modèle sous votre pinceau',
        text: 'Le sol monte et descend pendant que vous peignez. Ctrl+Z ou « Annuler » le remettent comme avant, et quand je refuse une case, je vous explique pourquoi.',
      },
      {
        title: 'Le défrichage a pris de la vitesse',
        text: 'Un habitant vient à bout d’une souche en une minute. Les racines ont fini par comprendre qu’il ne lâcherait pas.',
      },
      {
        title: 'Des nouvelles plus vives',
        text: 'Vos ordres, vos récoltes et vos expéditions se répercutent plus vite, et le « +500 » d’une récolte s’envole dès votre geste : j’ai cessé de faire patienter les messagers dans l’antichambre.',
      },
      {
        title: 'Un marché qui se tient au courant',
        text: 'La liste des offres se met à jour toute seule. Inutile de rouvrir la fenêtre pour apprendre que quelqu’un a acheté avant vous.',
      },
      {
        title: 'Cette fenêtre',
        text: 'Désormais, je vous raconte ce qui change à chaque nouvelle version. Vous pouvez me remercier, mais sans insister.',
      },
    ],
  },
];
