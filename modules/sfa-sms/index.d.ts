declare const SfaSms:{send(to:string,message:string):Promise<void>;getToken():Promise<string|null>;setToken(token:string):Promise<void>;deleteToken():Promise<void>;startQueue():Promise<void>;stopQueue():Promise<void>;isQueueEnabled():Promise<boolean>};
export default SfaSms;
