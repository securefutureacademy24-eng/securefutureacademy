declare const SfaSms:{send(to:string,message:string):Promise<void>;getToken():Promise<string|null>;setToken(token:string):Promise<void>;deleteToken():Promise<void>};
export default SfaSms;
