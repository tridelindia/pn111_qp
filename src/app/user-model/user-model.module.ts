export interface CurrentUser {
  id: number;
  name: string;
  username?: string;
  email: string;
  role: string;
  avatar: string;
  designation: string;
  is_admin?: boolean;
  permissions: { [page: string]: string[] } | any;
}
