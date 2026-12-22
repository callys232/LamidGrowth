/** Approved public language for the LAMID ONE platform and how it is used. */
export const platformMessaging = {
  description:
    'LAMID ONE is an intelligent operating environment that empowers people and organizations to access trusted expertise, execute projects, deliver results and achieve growth through continuous intelligence, decentralized decision-making, and structured delivery.',
  /** Roles line: shown on the product page and the sign-in page. */
  rolesLine: {
    lead: 'Switch between roles and contexts as your work demands. LAMID ONE updates as your reality changes —',
    accent: 'with you in control, always.',
  },
  humanControl:
    'You set the objective, review recommendations, and approve consequential work. Advisers can join when you want their perspective.',
  visitorPaths: [
    {
      title: 'Explore it yourself',
      description: 'Try the live module experience with your own questions.',
      label: 'Explore the live demo',
      href: '/demo',
    },
    {
      title: 'Talk with an adviser',
      description: 'Discuss your goals and the support that would help.',
      label: 'Talk with an adviser',
      href: '/contact',
    },
  ],
} as const;
