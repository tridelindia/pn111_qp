import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { LayoutComponent } from '../layout/layout.component';
import { GlobalDataService } from '../global-data/global-data.component';
import { AuthService } from '../services/auth.service';
import { ToastrService } from 'ngx-toastr';

@Component({
    selector: 'app-sidebar',
    imports: [CommonModule],
    standalone:true,
    templateUrl: './sidebar.component.html',
    styleUrl: './sidebar.component.css'
})
export class SidebarComponent implements OnInit{
  selectedIndex:number = 2;
   // No option selected by default
constructor(private lay:LayoutComponent, private data:GlobalDataService, private cdr:ChangeDetectorRef, private auth:AuthService, private toast:ToastrService){}
  // Method to set the selected index
  selectOption(index: number) {
   this.lay.selectedIndex = index;
   this.selectedIndex = this.lay.selectedIndex;
   this.data.index = index;
   localStorage.setItem('activePageIndex', index.toString());
   this.lay.isTopBarLoading= true;
   setTimeout(() => {
    this.lay.isTopBarLoading=false;
   }, 50);
   this.cdr.detectChanges();

  }
  permissions: { [key: string]: string[] } = {};
  
  ngOnInit(): void {
      const savedIndex = localStorage.getItem('activePageIndex');
      const initialIndex = savedIndex !== null ? parseInt(savedIndex, 10) : 0;
      this.selectOption(initialIndex);
      this.permissions = this.auth.getPermissions();
      this.auth.permissions$.subscribe((perms) => {
        this.permissions = perms && typeof perms === 'object' ? perms : {};
      });
  }
  logout() {
      this.auth.logout();
      this.toast.success('Logged out successfully');
  }
 

}
