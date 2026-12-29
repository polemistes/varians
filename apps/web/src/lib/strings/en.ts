/**
 * Every user-facing string, grouped by screen. Components import `s` from
 * '$lib/strings'. Plain English, no em dashes; keep this file the only place
 * where interface text lives so that it can be translated later.
 */

export const s = {
  app: {
    name: 'Varians',
    tagline: 'Scholarly digital editions of ancient texts',
  },

  shell: {
    library: 'Library',
    account: 'Account',
    admin: 'Administration',
    importPackage: 'Import',
    logIn: 'Log In',
    register: 'Register',
    logOut: 'Log Out',
    userMenu: 'Account Menu',
    signedInAs: 'Signed in as',
    skipToContent: 'Skip to content',
  },

  auth: {
    tooManyAttempts: (minutes: number) =>
      `Too many attempts. Try again in ${minutes === 1 ? 'a minute' : `${minutes} minutes`}.`,
    logInTitle: 'Log In',
    registerTitle: 'Create an Account',
    /** The same words as links that stand in a sentence or under a form: not headings. */
    logInLink: 'Log in',
    registerLink: 'Create an account',
    email: 'Email',
    name: 'Name',
    password: 'Password',
    passwordHint: 'At least 8 characters.',
    logInAction: 'Log In',
    registerAction: 'Create Account',
    noAccount: 'No account yet?',
    haveAccount: 'Already have an account?',
    licenceBefore: 'What you publish here is published under',
    licenceAfter: '. Making an account means you agree to that.',
    invalidCredentials: 'The email or password is wrong.',
    emailTaken: 'An account with this email already exists.',
    emailInvalid: 'Enter a valid email address.',
    emailTooLong: 'The email address is too long.',
    passwordRequired: 'Enter your password.',
    passwordTooShort: 'Use at least 8 characters.',
    passwordTooLong: 'Use at most 200 characters.',
    nameRequired: 'Enter a name.',
    nameTooLong: 'Use at most 120 characters.',
    forgotPassword: 'Forgotten your password?',
    // Confirming the address.
    confirmTitle: 'Confirm Your Address',
    confirmSent: (email: string) =>
      `A link to confirm the address has been sent to ${email}. It is valid for a day; once the address is confirmed, you can log in.`,
    confirmNotSent:
      'The account has been made, but the message to confirm its address could not be sent. Ask the administrator of this installation.',
    unconfirmedSent:
      'This address has not been confirmed yet. A new link to confirm it has been sent to it.',
    unconfirmed:
      'This address has not been confirmed yet. Open the link in the message sent to it.',
    confirmedTitle: 'Address Confirmed',
    confirmed: 'The address is confirmed.',
    confirmInvalid:
      'This link is no longer valid: a link can be used once, and for a day. Log in to have a new one sent.',
    // Setting a new password.
    resetTitle: 'New Password',
    resetAction: 'Send Link',
    resetSent:
      'If an account has this address, a link to set a new password has been sent to it. The link is valid for an hour.',
    resetWithoutMail:
      'This installation does not send mail. Ask its administrator for a link to set a new password.',
    newPassword: 'New Password',
    repeatPassword: 'Repeat the new password',
    passwordsDiffer: 'The two passwords differ.',
    setPassword: 'Set Password',
    resetInvalid:
      'This link is no longer valid: a link can be used once, and only for a limited time.',
    resetAgain: 'Ask for a new link',
  },

  account: {
    title: 'Account',
    offersSection: 'Offers',
    offersHint:
      'Editions and transcripts handed from one owner to another. Ownership moves when the person named accepts.',
    offerFrom: (name: string) => `from ${name}`,
    offeredTo: (name: string) => `offered to ${name}`,
    accept: 'Accept',
    decline: 'Decline',
    withdraw: 'Withdraw',
    nameSection: 'Name',
    nameHint: 'Shown beside the records you own and in the history of every text you edit.',
    tokensSection: 'Tokens',
    tokensHint:
      'A token lets another installation of Varians, or a script, read and send packages of the works you may see, as you.',
    tokenName: 'Name of a New Token',
    makeToken: 'Make New Token',
    tokenMade: 'Copy the token now: it is not shown again.',
    tokenRevoked: 'The token has been revoked.',
    lastUsed: 'last used',
    neverUsed: 'not used yet',
    orcidSection: 'ORCID iD',
    orcidHint: 'Named with your work in citations, in the TEI and in the archive.',
    orcid: 'ORCID iD',
    orcidSaved: 'Your ORCID iD has been saved.',
    orcidCleared: 'Your ORCID iD has been removed.',
    orcidClaimed: (name: string) =>
      `Your ORCID iD has been saved. The work recorded for ${name} under this iD is now yours.`,
    orcidInvalid: 'This is not an ORCID iD: sixteen digits, the last possibly X.',
    orcidTaken: 'Another account has this ORCID iD.',
    passwordSection: 'Password',
    appearanceSection: 'Appearance',
    currentPassword: 'Current Password',
    newPassword: 'New Password',
    confirmPassword: 'Repeat the new password',
    save: 'Save',
    changePassword: 'Change Password',
    font: 'Text Face',
    fontGaramond: 'EB Garamond',
    fontCardo: 'Cardo',
    theme: 'Theme',
    themeSystem: 'Follow the system',
    themeLight: 'Light',
    themeDark: 'Dark',
    saved: 'Saved.',
    nameSaved: 'Your name has been changed.',
    passwordChanged: 'Your password has been changed.',
    wrongPassword: 'The current password is wrong.',
    passwordsDiffer: 'The two passwords differ.',
    sample: 'Μῆνιν ἄειδε θεὰ Πηληϊάδεω Ἀχιλῆος οὐλομένην',
    sampleLatin: 'Arma virumque cano, Troiae qui primus ab oris',
  },

  admin: {
    title: 'Administration',
    usersTitle: 'Users',
    usersLead:
      'Editors may edit anything but not delete, publish or grant; administrators may do everything.',
    exportInstallation: 'Export the installation as a package',
    user: 'User',
    email: 'Email',
    role: 'Role',
    joined: 'Joined',
    change: 'Change',
    you: 'You',
    roles: {
      member: 'Member',
      editor: 'Editor',
      administrator: 'Administrator',
    } as Record<string, string>,
    lastAdministrator: 'The only administrator cannot be demoted.',
    userNotFound: 'That user no longer exists.',
    roleChanged: (name: string, role: string) => `${name} is now ${role.toLowerCase()}.`,
    noUsers: 'No users yet.',
    password: 'Password',
    sendResetLink: 'Send Reset Link',
    makeResetLink: 'Make Reset Link',
    /** The label of the field that shows the link once made: a field's label is in sentence case, the button's is not. */
    makeResetLinkLabel: 'Make reset link',
    resetLinkSent: (name: string) => `A link to set a new password has been sent to ${name}.`,
    resetLinkMade: (name: string) =>
      `A link to set a new password for ${name}, valid for a day and for one use. Give it to them by a means you trust.`,
    resetLinkNotSent: 'The message could not be sent.',
  },

  common: {
    close: 'Close',
    cancel: 'Cancel',
    confirm: 'Confirm',
    save: 'Save',
    delete: 'Delete',
    loading: 'Loading',
    search: 'Search',
    dismiss: 'Dismiss',
    menu: 'Menu',
    required: 'Required',
    optional: 'Optional',
    back: 'Back',
    backToLibrary: 'Back to the Library',
    nothingHere: 'Nothing here yet.',
    openInNewTab: 'Opens in a new tab',
    invalidForm: 'Check the fields marked below.',
    chooseFile: 'Choose File…',
  },

  /** Asked before a page is left whose changes are not saved. */
  leave: {
    title: 'Leave without Saving?',
    body: 'The changes on this page have not been saved.',
    leave: 'Leave',
    stay: 'Stay',
  },

  errors: {
    notFoundTitle: 'Nothing Here',
    notFoundText: 'The page you asked for does not exist, or it has moved.',
    forbiddenTitle: 'Not Allowed',
    forbiddenText:
      'You are not allowed to see this. If someone shared it with you, ask them to check the grant.',
    unauthorizedTitle: 'Log In First',
    unauthorizedText: 'This page needs an account.',
    genericTitle: 'Something Went Wrong',
    genericText: 'An unexpected error occurred. Try again, and tell us if it keeps happening.',
    status: (status: number) => `Error ${status}`,
  },
};

export type Strings = typeof s;
